import argparse
import csv
import json
import os
import platform
import time
from collections import deque
from datetime import datetime
from pathlib import Path
from typing import Any

import numpy as np

from rl.evaluate import end_reason, run_config, run_episode, summarize
from rl.jumpking_env import ROOT, JumpKingEnv

EPISODE_FIELDS = [
    "timesteps",
    "seconds",
    "return",
    "decisions",
    "frames",
    "falls",
    "best_height",
    "max_screen",
    "reached_goal",
    "end_reason",
]
GENERATION_FIELDS = [
    "timesteps",
    "seconds",
    "episodes",
    "return_mean",
    "best_height_mean",
    "best_height_max",
    "max_screen_mean",
    "max_screen_max",
    "falls_mean",
    "success_rate",
]


def make_env(config: dict[str, Any]):
    def init() -> JumpKingEnv:
        return JumpKingEnv(config=config)

    return init


class PolicyAgent:
    name = "ppo"

    def __init__(self, model, deterministic: bool):
        self.model = model
        self.deterministic = deterministic

    def reset(self, seed: int) -> None:
        pass

    def act(self, obs: np.ndarray, mask: np.ndarray) -> int:
        action, _ = self.model.predict(obs, action_masks=mask, deterministic=self.deterministic)
        return int(action)


def build_callbacks(args, out: Path, env_config: dict[str, Any], gen_env: JumpKingEnv):
    from stable_baselines3.common.callbacks import BaseCallback, CallbackList, CheckpointCallback

    class TrainLog(BaseCallback):
        def __init__(self):
            super().__init__()
            self.recent: deque[dict[str, Any]] = deque(maxlen=100)
            self.start = time.perf_counter()
            self.start_steps = 0
            self.file = None
            self.writer = None

        def _on_training_start(self) -> None:
            self.start = time.perf_counter()
            self.start_steps = self.num_timesteps
            path = out / "train_episodes.csv"
            new = not path.exists()
            self.file = open(path, "a", newline="", encoding="utf-8")
            self.writer = csv.DictWriter(self.file, fieldnames=EPISODE_FIELDS)
            if new:
                self.writer.writeheader()

        def _on_step(self) -> bool:
            for done, info in zip(self.locals["dones"], self.locals["infos"]):
                if not done:
                    continue
                row = {
                    "timesteps": self.num_timesteps,
                    "seconds": round(time.perf_counter() - self.start, 1),
                    "return": round(float(info["episode"]["r"]), 6),
                    "decisions": info["decisions"],
                    "frames": info["frames"],
                    "falls": info["falls"],
                    "best_height": info["bestHeight"],
                    "max_screen": info["maxScreen"],
                    "reached_goal": int(info["reachedGoal"]),
                    "end_reason": end_reason(bool(info["reachedGoal"]), info, env_config),
                }
                self.writer.writerow(row)
                self.recent.append(row)
            return True

        def _on_rollout_end(self) -> None:
            self.file.flush()
            if self.recent:
                rows = list(self.recent)
                self.logger.record("episodes/best_height_mean", float(np.mean([r["best_height"] for r in rows])))
                self.logger.record("episodes/max_screen_mean", float(np.mean([r["max_screen"] for r in rows])))
                self.logger.record("episodes/max_screen_max", max(r["max_screen"] for r in rows))
                self.logger.record("episodes/falls_mean", float(np.mean([r["falls"] for r in rows])))
                self.logger.record("episodes/success_rate", float(np.mean([r["reached_goal"] for r in rows])))
            elapsed = time.perf_counter() - self.start
            done = self.num_timesteps - self.start_steps
            if done > 0:
                remaining = max(self.model._total_timesteps - self.num_timesteps, 0)
                self.logger.record("time/eta_min", round(remaining * elapsed / done / 60, 1))

        def _on_training_end(self) -> None:
            if self.file:
                self.file.close()

    class Generations(BaseCallback):
        def __init__(self):
            super().__init__()
            self.next = 0
            self.last = -1
            self.best = -np.inf
            self.start = time.perf_counter()
            self.dir = out / "generations"

        def _on_training_start(self) -> None:
            self.dir.mkdir(exist_ok=True)
            self.start = time.perf_counter()
            self.next = self.num_timesteps
            self.run()

        def _on_step(self) -> bool:
            if self.num_timesteps >= self.next:
                self.run()
            return True

        def _on_training_end(self) -> None:
            if self.last != self.num_timesteps:
                self.run()

        def run(self) -> None:
            steps = self.num_timesteps
            self.last = steps
            self.next = steps + args.generation_every
            agent = PolicyAgent(self.model, args.generation_deterministic)
            rows, replays = [], []
            for i in range(args.generation_episodes):
                row, replay = run_episode(gen_env, agent, args.generation_seed + i)
                rows.append(row)
                replays.append(replay)
            summary = summarize(rows)
            label = f"krok {steps:,}".replace(",", " ")
            (self.dir / f"gen_{steps:010d}_replays.json").write_text(
                json.dumps({"format": "jumpking-replays", "version": 1, "agent": "ppo", "label": label, "timesteps": steps, "episodes": replays}),
                encoding="utf-8",
            )
            record = {
                "timesteps": steps,
                "seconds": round(time.perf_counter() - self.start, 1),
                "episodes": len(rows),
                "return_mean": round(summary["return"]["mean"], 6),
                "best_height_mean": summary["best_height"]["mean"],
                "best_height_max": summary["best_height"]["max"],
                "max_screen_mean": summary["max_screen"]["mean"],
                "max_screen_max": summary["max_screen"]["max"],
                "falls_mean": summary["falls"]["mean"],
                "success_rate": summary["success_rate"],
            }
            path = out / "generations.csv"
            new = not path.exists()
            with open(path, "a", newline="", encoding="utf-8") as f:
                writer = csv.DictWriter(f, fieldnames=GENERATION_FIELDS)
                if new:
                    writer.writeheader()
                writer.writerow(record)
            for key in ("best_height_mean", "max_screen_mean", "max_screen_max", "success_rate", "return_mean"):
                self.logger.record(f"generation/{key}", record[key])
            if record["best_height_mean"] > self.best:
                self.best = record["best_height_mean"]
                self.model.save(out / "best_model")
            print(
                f"[pokolenie {label}] najwyższa wysokość śr. {record['best_height_mean']:.0f} px "
                f"(maks. {record['best_height_max']:.0f}), ekran śr. {record['max_screen_mean']:.2f} "
                f"(maks. {record['max_screen_max']:.0f}), meta {record['success_rate']:.0%}",
                flush=True,
            )

    checkpoint = CheckpointCallback(
        save_freq=max(args.checkpoint_every // args.n_envs, 1),
        save_path=str(out / "checkpoints"),
        name_prefix="ppo",
    )
    return CallbackList([TrainLog(), Generations(), checkpoint])


def versions() -> dict[str, str]:
    import gymnasium
    import sb3_contrib
    import stable_baselines3
    import torch

    return {
        "python": platform.python_version(),
        "torch": torch.__version__,
        "gymnasium": gymnasium.__version__,
        "stable_baselines3": stable_baselines3.__version__,
        "sb3_contrib": sb3_contrib.__version__,
        "numpy": np.__version__,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Trening MaskablePPO w środowisku JumpKingEnv")
    parser.add_argument("--steps", type=int, default=5_000_000, help="liczba kroków (decyzji) w tym przebiegu")
    parser.add_argument("--n-envs", type=int, default=16)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--config", default="{}", help="nadpisanie konfiguracji środowiska jako JSON")
    parser.add_argument("--name", help="nazwa przebiegu (domyślnie data i godzina)")
    parser.add_argument("--out", help="katalog przebiegu (domyślnie results/runs/<nazwa>)")
    parser.add_argument("--resume", help="ścieżka do modelu .zip, od którego kontynuować trening")
    parser.add_argument("--lr", type=float, default=3e-4)
    parser.add_argument("--n-steps", type=int, default=1024)
    parser.add_argument("--batch-size", type=int, default=1024)
    parser.add_argument("--n-epochs", type=int, default=10)
    parser.add_argument("--gamma", type=float, help="współczynnik dyskontowania (domyślnie z konfiguracji środowiska)")
    parser.add_argument("--gae-lambda", type=float, default=0.95)
    parser.add_argument("--clip-range", type=float, default=0.2)
    parser.add_argument("--ent-coef", type=float, default=0.0)
    parser.add_argument("--vf-coef", type=float, default=0.5)
    parser.add_argument("--net-arch", default="64,64", help="warstwy ukryte, np. 64,64")
    parser.add_argument("--checkpoint-every", type=int, default=1_000_000)
    parser.add_argument("--generation-every", type=int, default=500_000)
    parser.add_argument("--generation-episodes", type=int, default=20)
    parser.add_argument("--generation-seed", type=int, default=100_000)
    parser.add_argument("--generation-deterministic", action="store_true", help="pokolenia grają deterministycznie (domyślnie losują z polityki)")
    parser.add_argument("--torch-threads", type=int, default=0, help="liczba wątków PyTorcha (0 = domyślnie)")
    args = parser.parse_args()

    import torch
    from sb3_contrib import MaskablePPO
    from stable_baselines3.common.logger import configure
    from stable_baselines3.common.vec_env import SubprocVecEnv, VecMonitor

    if args.torch_threads > 0:
        torch.set_num_threads(args.torch_threads)

    config = json.loads(args.config)
    if args.resume:
        config = {**run_config(Path(args.resume)), **config}
    if args.gamma is not None:
        config["gamma"] = args.gamma
    name = args.name or datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
    out = Path(args.out) if args.out else ROOT / "results" / "runs" / name
    out.mkdir(parents=True, exist_ok=True)

    gen_env = JumpKingEnv(config=config)
    env_config = gen_env.config
    net_arch = [int(n) for n in args.net_arch.split(",") if n]
    hyper = {
        "learning_rate": args.lr,
        "n_steps": args.n_steps,
        "batch_size": args.batch_size,
        "n_epochs": args.n_epochs,
        "gamma": env_config["gamma"],
        "gae_lambda": args.gae_lambda,
        "clip_range": args.clip_range,
        "ent_coef": args.ent_coef,
        "vf_coef": args.vf_coef,
        "policy_kwargs": {"net_arch": {"pi": net_arch, "vf": net_arch}},
    }
    run_info = {
        "name": name,
        "started": datetime.now().isoformat(timespec="seconds"),
        "steps": args.steps,
        "n_envs": args.n_envs,
        "seed": args.seed,
        "resume": args.resume,
        "env_config": env_config,
        "hyperparameters": hyper,
        "generations": {
            "every": args.generation_every,
            "episodes": args.generation_episodes,
            "seed": args.generation_seed,
            "deterministic": args.generation_deterministic,
        },
        "versions": versions(),
        "cpu_count": os.cpu_count(),
        "torch_threads": torch.get_num_threads(),
    }
    (out / "run.json").write_text(json.dumps(run_info, indent=2, ensure_ascii=False), encoding="utf-8")

    venv = VecMonitor(SubprocVecEnv([make_env(config) for _ in range(args.n_envs)]))
    if args.resume:
        model = MaskablePPO.load(args.resume, env=venv, device="cpu")
        run_info["hyperparameters"] = {
            "learning_rate": model.learning_rate,
            "n_steps": model.n_steps,
            "batch_size": model.batch_size,
            "n_epochs": model.n_epochs,
            "gamma": model.gamma,
            "gae_lambda": model.gae_lambda,
            "clip_range": model.clip_range(1.0),
            "ent_coef": model.ent_coef,
            "vf_coef": model.vf_coef,
            "policy_kwargs": {"net_arch": model.policy_kwargs.get("net_arch")},
        }
        run_info["resumed_from_timesteps"] = int(model.num_timesteps)
        (out / "run.json").write_text(json.dumps(run_info, indent=2, ensure_ascii=False), encoding="utf-8")
    else:
        model = MaskablePPO("MlpPolicy", venv, seed=args.seed, device="cpu", verbose=1, **hyper)
    formats = ["stdout", "csv"]
    try:
        import tensorboard  # noqa: F401

        formats.append("tensorboard")
    except ImportError:
        pass
    model.set_logger(configure(str(out), formats))

    print(f"Przebieg {name}: {args.steps:,} kroków, {args.n_envs} środowisk, wyniki w {out}".replace(",", " "), flush=True)
    start = time.perf_counter()
    initial_steps = int(model.num_timesteps)
    interrupted = False
    try:
        model.learn(
            total_timesteps=args.steps,
            callback=build_callbacks(args, out, env_config, gen_env),
            reset_num_timesteps=not args.resume,
        )
    except KeyboardInterrupt:
        interrupted = True
        print("\nPrzerwano (Ctrl+C), zapisuję model…", flush=True)
    model.save(out / "model")
    elapsed = time.perf_counter() - start

    run_info.update(
        {
            "finished": datetime.now().isoformat(timespec="seconds"),
            "interrupted": interrupted,
            "timesteps": int(model.num_timesteps),
            "seconds": round(elapsed, 1),
            "steps_per_second": round((model.num_timesteps - initial_steps) / elapsed, 1) if elapsed > 0 else None,
        }
    )
    (out / "run.json").write_text(json.dumps(run_info, indent=2, ensure_ascii=False), encoding="utf-8")
    for closer in (venv.close, gen_env.close):
        try:
            closer()
        except (EOFError, BrokenPipeError, ConnectionResetError, OSError):
            pass
    print(f"Koniec: {model.num_timesteps:,} kroków w {elapsed / 60:.1f} min. Model: {out / 'model.zip'}".replace(",", " "))


if __name__ == "__main__":
    main()
