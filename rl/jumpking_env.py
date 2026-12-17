import json
import shutil
import subprocess
from pathlib import Path
from typing import Any

import gymnasium as gym
import numpy as np
from gymnasium import spaces

ROOT = Path(__file__).resolve().parent.parent
SERVER = ROOT / "src" / "headless" / "server.ts"
OBS_LIMIT = 2.0


class JumpKingEnvError(RuntimeError):
    pass


class JumpKingEnv(gym.Env):
    metadata = {"render_modes": []}

    def __init__(self, config: dict[str, Any] | None = None, map_name: str = "main", node: str | None = None):
        super().__init__()
        node_path = node or shutil.which("node")
        if node_path is None:
            raise JumpKingEnvError("Nie znaleziono programu node w PATH")
        self._proc = subprocess.Popen(
            [node_path, str(SERVER)],
            cwd=ROOT,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            bufsize=1,
        )
        hello = self._call({"cmd": "init", "map": map_name, "config": config or {}})
        self.config: dict[str, Any] = hello["config"]
        self.map_name: str = hello["map"]
        self.observation_space = spaces.Box(-OBS_LIMIT, OBS_LIMIT, (hello["observationSize"],), np.float32)
        self.action_space = spaces.Discrete(hello["actionCount"])
        self._mask = np.ones(hello["actionCount"], dtype=bool)
        self.episode_seed: int | None = None

    def _call(self, request: dict[str, Any]) -> dict[str, Any]:
        if self._proc.poll() is not None:
            raise JumpKingEnvError(f"Proces node zakończył się (kod {self._proc.returncode})")
        assert self._proc.stdin is not None and self._proc.stdout is not None
        self._proc.stdin.write(json.dumps(request) + "\n")
        self._proc.stdin.flush()
        line = self._proc.stdout.readline()
        if not line:
            raise JumpKingEnvError("Proces node nie odpowiedział")
        response = json.loads(line)
        if "error" in response:
            raise JumpKingEnvError(response["error"])
        return response

    def _unpack(self, response: dict[str, Any]) -> np.ndarray:
        self._mask = np.frombuffer(response["mask"].encode("ascii"), dtype=np.uint8) == ord("1")
        return np.asarray(response["obs"], dtype=np.float32)

    def reset(self, *, seed: int | None = None, options: dict[str, Any] | None = None):
        super().reset(seed=seed)
        self.episode_seed = int(self.np_random.integers(0, 2**32))
        response = self._call({"cmd": "reset", "seed": self.episode_seed})
        return self._unpack(response), response["info"]

    def step(self, action):
        response = self._call({"cmd": "step", "action": int(action)})
        obs = self._unpack(response)
        return obs, float(response["reward"]), bool(response["terminated"]), bool(response["truncated"]), response["info"]

    def action_masks(self) -> np.ndarray:
        return self._mask.copy()

    def replay(self) -> dict[str, Any]:
        return self._call({"cmd": "replay"})["replay"]

    def close(self):
        proc = getattr(self, "_proc", None)
        if proc is None or proc.poll() is not None:
            return
        try:
            self._call({"cmd": "close"})
            proc.wait(timeout=5)
        except (JumpKingEnvError, OSError, subprocess.TimeoutExpired, ValueError):
            proc.kill()
        finally:
            for stream in (proc.stdin, proc.stdout):
                if stream is not None:
                    stream.close()

    def __del__(self):
        self.close()
