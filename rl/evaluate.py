import argparse
import csv
import json
import time
from pathlib import Path
from typing import Any

import numpy as np

from rl.agents import AGENTS
from rl.jumpking_env import ROOT, JumpKingEnv

FIELDS = [
    "agent",
    "episode",
    "reset_seed",
    "episode_seed",
    "return",
    "decisions",
    "frames",
    "falls",
    "lost_height",
    "screens_lost",
    "best_height",
    "max_screen",
    "invalid_actions",
    "reached_goal",
    "end_reason",
]
SUMMARY_FIELDS = ["return", "decisions", "falls", "lost_height", "best_height", "max_screen"]


class PPOAgent:
    name = "ppo"

    def __init__(self, model_path: str, deterministic: bool = True):
        from sb3_contrib import MaskablePPO

        self.model = MaskablePPO.load(model_path, device="cpu")
        self.deterministic = deterministic

    def reset(self, seed: int) -> None:
        pass

    def act(self, obs: np.ndarray, mask: np.ndarray) -> int:
        action, _ = self.model.predict(obs, action_masks=mask, deterministic=self.deterministic)
        return int(action)


def run_config(model_path: Path) -> dict[str, Any]:
    for folder in (model_path.parent, model_path.parent.parent):
        path = folder / "run.json"
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8")).get("env_config", {})
    return {}


def end_reason(terminated: bool, info: dict[str, Any], config: dict[str, Any]) -> str:
    if terminated:
        return "goal"
    if info.get("stuck"):
        return "stuck"
    if info["decisions"] >= config["maxDecisions"]:
        return "max_decisions"
    return "no_progress"


def run_episode(env: JumpKingEnv, agent, reset_seed: int) -> tuple[dict[str, Any], dict[str, Any]]:
    obs, info = env.reset(seed=reset_seed)
    agent.reset(reset_seed)
    total = 0.0
    terminated = truncated = False
    while not (terminated or truncated):
        obs, reward, terminated, truncated, info = env.step(agent.act(obs, env.action_masks()))
        total += reward
    row = {
        "agent": agent.name,
        "reset_seed": reset_seed,
        "episode_seed": env.episode_seed,
        "return": round(total, 6),
        "decisions": info["decisions"],
        "frames": info["frames"],
        "falls": info["falls"],
        "lost_height": info["lostHeight"],
        "screens_lost": info["screensLost"],
        "best_height": info["bestHeight"],
        "max_screen": info["maxScreen"],
        "invalid_actions": info["invalidActions"],
        "reached_goal": int(info["reachedGoal"]),
        "end_reason": end_reason(terminated, info, env.config),
    }
    return row, env.replay()


def summarize(rows: list[dict[str, Any]]) -> dict[str, Any]:
    summary: dict[str, Any] = {"episodes": len(rows), "success_rate": float(np.mean([r["reached_goal"] for r in rows]))}
    for field in SUMMARY_FIELDS:
        values = np.array([r[field] for r in rows], dtype=float)
        summary[field] = {"mean": float(values.mean()), "std": float(values.std()), "min": float(values.min()), "max": float(values.max())}
    reasons: dict[str, int] = {}
    for r in rows:
        reasons[r["end_reason"]] = reasons.get(r["end_reason"], 0) + 1
    summary["end_reasons"] = reasons
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Ewaluacja agenta w środowisku JumpKingEnv")
    parser.add_argument("--agent", choices=[*AGENTS, "ppo"], required=True)
    parser.add_argument("--model", help="ścieżka do modelu MaskablePPO (dla --agent ppo)")
    parser.add_argument("--episodes", type=int, default=50)
    parser.add_argument("--seed", type=int, default=1000, help="ziarno pierwszego epizodu; kolejne to seed+1, seed+2, ...")
    parser.add_argument("--config", default="{}", help="nadpisanie konfiguracji środowiska jako JSON")
    parser.add_argument("--out", help="katalog wyników (domyślnie results/eval_<agent>)")
    args = parser.parse_args()

    config = json.loads(args.config)
    if args.agent == "ppo" and args.model:
        config = {**run_config(Path(args.model)), **config}
    env = JumpKingEnv(config=config)
    levels, nearby = env.config["jumpLevels"], env.config["nearbyPlatforms"]
    if args.agent == "ppo":
        if not args.model:
            parser.error("--agent ppo wymaga --model")
        agent = PPOAgent(args.model)
    else:
        agent = AGENTS[args.agent](levels, nearby)

    out = Path(args.out) if args.out else ROOT / "results" / f"eval_{args.agent}"
    out.mkdir(parents=True, exist_ok=True)
    rows, replays = [], []
    start = time.perf_counter()
    for i in range(args.episodes):
        row, replay = run_episode(env, agent, args.seed + i)
        row["episode"] = i
        rows.append(row)
        replays.append(replay)
        print(
            f"[{i + 1}/{args.episodes}] zwrot {row['return']:8.3f}  decyzje {row['decisions']:5d}  "
            f"ekran {row['max_screen']:2d}  upadki {row['falls']:3d}  koniec: {row['end_reason']}",
            flush=True,
        )
    env.close()
    elapsed = time.perf_counter() - start

    with open(out / "episodes.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    summary = {
        "agent": agent.name,
        "model": args.model,
        "seed": args.seed,
        "config": env.config,
        "seconds": round(elapsed, 1),
        **summarize(rows),
    }
    (out / "summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    (out / "replays.json").write_text(
        json.dumps({"format": "jumpking-replays", "version": 1, "agent": agent.name, "episodes": replays}),
        encoding="utf-8",
    )
    print(
        f"\n{agent.name}: {summary['episodes']} epizodów w {elapsed:.0f} s, skuteczność {summary['success_rate']:.0%}, "
        f"średni najwyższy ekran {summary['max_screen']['mean']:.2f} (maks. {summary['max_screen']['max']:.0f}), "
        f"średni zwrot {summary['return']['mean']:.3f}\nWyniki: {out}"
    )


if __name__ == "__main__":
    main()
