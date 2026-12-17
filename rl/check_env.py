import argparse
import time

import numpy as np
from gymnasium.utils.env_checker import check_env as gym_check_env
from stable_baselines3.common.env_checker import check_env as sb3_check_env
from stable_baselines3.common.vec_env import SubprocVecEnv

from rl.jumpking_env import JumpKingEnv


def random_masked_action(rng: np.random.Generator, mask: np.ndarray) -> int:
    return int(rng.choice(np.flatnonzero(mask)))


def check_api() -> None:
    env = JumpKingEnv()
    gym_check_env(env, skip_render_check=True)
    sb3_check_env(env, warn=True)
    env.close()
    print("check_env (Gymnasium i SB3): OK")


def check_determinism() -> None:
    runs = []
    for _ in range(2):
        env = JumpKingEnv()
        rng = np.random.default_rng(0)
        obs, _ = env.reset(seed=123)
        trace = [obs]
        for _ in range(200):
            obs, _, terminated, truncated, _ = env.step(random_masked_action(rng, env.action_masks()))
            trace.append(obs)
            if terminated or truncated:
                break
        runs.append(np.stack(trace))
        env.close()
    assert np.array_equal(runs[0], runs[1]), "Dwa przebiegi z tym samym ziarnem się różnią"
    print(f"Determinizm: OK ({len(runs[0]) - 1} kroków identycznych)")


def check_episode() -> None:
    env = JumpKingEnv()
    rng = np.random.default_rng(1)
    obs, info = env.reset(seed=1)
    total, steps = 0.0, 0
    while True:
        obs, reward, terminated, truncated, info = env.step(random_masked_action(rng, env.action_masks()))
        total += reward
        steps += 1
        if terminated or truncated:
            break
    replay = env.replay()
    env.close()
    assert len(replay["actions"]) == steps
    print(
        f"Pełny epizod losowy: {steps} decyzji, zwrot {total:.3f}, "
        f"najwyższy ekran {info['maxScreen']}, upadki {info['falls']}, "
        f"{'meta' if terminated else 'przerwany'}; powtórka: {len(replay['actions'])} akcji"
    )


def measure_single(seconds: float) -> float:
    env = JumpKingEnv()
    rng = np.random.default_rng(2)
    env.reset(seed=2)
    decisions = 0
    start = time.perf_counter()
    while time.perf_counter() - start < seconds:
        _, _, terminated, truncated, _ = env.step(random_masked_action(rng, env.action_masks()))
        decisions += 1
        if terminated or truncated:
            env.reset()
    env.close()
    return decisions / (time.perf_counter() - start)


def measure_vec(n_envs: int, seconds: float) -> float:
    vec = SubprocVecEnv([lambda: JumpKingEnv() for _ in range(n_envs)])
    vec.seed(3)
    vec.reset()
    rng = np.random.default_rng(3)
    decisions = 0
    start = time.perf_counter()
    while time.perf_counter() - start < seconds:
        masks = np.stack(vec.env_method("action_masks"))
        actions = np.array([random_masked_action(rng, m) for m in masks])
        vec.step(actions)
        decisions += n_envs
    vec.close()
    return decisions / (time.perf_counter() - start)


def main() -> None:
    parser = argparse.ArgumentParser(description="Sprawdzenie środowiska JumpKingEnv i pomiar wydajności")
    parser.add_argument("--seconds", type=float, default=5.0)
    parser.add_argument("--envs", type=int, nargs="*", default=[4, 8])
    args = parser.parse_args()
    check_api()
    check_determinism()
    check_episode()
    print(f"Wydajność, 1 środowisko: {measure_single(args.seconds):.0f} decyzji/s")
    for n in args.envs:
        print(f"Wydajność, SubprocVecEnv × {n}: {measure_vec(n, args.seconds):.0f} decyzji/s")


if __name__ == "__main__":
    main()
