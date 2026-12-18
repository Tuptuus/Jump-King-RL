from dataclasses import dataclass

import numpy as np

GRAVITY = 0.2571429
JUMP = -8.742858
SPEED = 3.5
MAX_FALL = 10.0
FULL_CHARGE_FRAMES = 36
SCREEN_W = 480.0
SCREEN_H = 360.0
BASE_SIZE = 11
PLATFORM_SIZE = 6
WAIT, WALK_LEFT, WALK_RIGHT, FIRST_JUMP = 0, 1, 2, 3
DIRECTIONS = (-1, 0, 1)
MIN_RISE = 8.0
LANDING_MARGIN = 3.0
EDGE_DISTANCE = 12.0
MAX_SIM_FRAMES = 240
POSITION_BUCKET = 8
MIN_GAIN = 4.0


@dataclass(frozen=True)
class Platform:
    dx: float
    dy: float
    width: float

    @property
    def left(self) -> float:
        return self.dx - self.width / 2

    @property
    def right(self) -> float:
        return self.dx + self.width / 2


def jump_index(direction: int, level: int, levels: int) -> int:
    return FIRST_JUMP + DIRECTIONS.index(direction) * levels + (level - 1)


def jump_power(level: int, levels: int) -> float:
    return max(1, round(FULL_CHARGE_FRAMES * level / levels)) / FULL_CHARGE_FRAMES


def platforms_from_obs(obs: np.ndarray, count: int) -> list[Platform]:
    result = []
    for i in range(count):
        base = BASE_SIZE + PLATFORM_SIZE * i
        width = float(obs[base + 2]) * SCREEN_W
        if width <= 0:
            continue
        result.append(Platform(float(obs[base]) * SCREEN_W, float(obs[base + 1]) * SCREEN_H, width))
    return result


def lands_on(direction: int, power: float, target: Platform) -> bool:
    x, y = 0.0, 0.0
    vx = direction * SPEED
    vy = JUMP * power
    top = -target.dy
    for _ in range(MAX_SIM_FRAMES):
        previous = y
        x += vx
        y += vy
        falling = vy > 0
        vy = min(vy + GRAVITY, MAX_FALL)
        if falling and previous <= top <= y:
            return target.left + LANDING_MARGIN <= x <= target.right - LANDING_MARGIN
        if falling and previous > top:
            return False
    return False


class RandomAgent:
    name = "random"

    def __init__(self, levels: int, nearby: int, seed: int = 0):
        self.rng = np.random.default_rng(seed)

    def reset(self, seed: int) -> None:
        self.rng = np.random.default_rng(seed)

    def act(self, obs: np.ndarray, mask: np.ndarray) -> int:
        return int(self.rng.choice(np.flatnonzero(mask)))


def position_of(obs: np.ndarray, screens: int) -> tuple[tuple[int, int, int], float]:
    screen = int(round(float(obs[2]) * (screens - 1)))
    x = float(obs[0]) * SCREEN_W
    height = float(obs[1]) * SCREEN_H + screen * SCREEN_H
    return (screen, int(x // POSITION_BUCKET), int(round(height))), height


class HeuristicAgent:
    name = "heuristic"

    def __init__(self, levels: int, nearby: int, seed: int = 0, screens: int = 43):
        self.levels = levels
        self.nearby = nearby
        self.screens = screens
        self.rng = np.random.default_rng(seed)
        self.failed: dict[tuple[int, int, int], set[int]] = {}
        self.previous: tuple[tuple[int, int, int], int, float] | None = None
        self.explore_direction = 1

    def reset(self, seed: int) -> None:
        self.rng = np.random.default_rng(seed)
        self.failed = {}
        self.previous = None
        self.explore_direction = 1

    def best_jump(self, platforms: list[Platform], mask: np.ndarray, failed: set[int]) -> int | None:
        above = sorted((p for p in platforms if p.dy > MIN_RISE), key=lambda p: (-p.dy, abs(p.dx)))
        level = sorted(
            (p for p in platforms if abs(p.dy) <= MIN_RISE and not (p.left <= 0 <= p.right)),
            key=lambda p: abs(p.dx),
        )
        for target in above + level:
            for level in range(1, self.levels + 1):
                for direction in DIRECTIONS:
                    action = jump_index(direction, level, self.levels)
                    if mask[action] and action not in failed and lands_on(direction, jump_power(level, self.levels), target):
                        return action
        return None

    def choose(self, obs: np.ndarray, mask: np.ndarray, failed: set[int]) -> int:
        platforms = platforms_from_obs(obs, self.nearby)
        action = self.best_jump(platforms, mask, failed)
        if action is not None:
            return action
        for _ in range(2):
            walk = WALK_RIGHT if self.explore_direction > 0 else WALK_LEFT
            if mask[walk] and walk not in failed and not self.at_edge(platforms):
                return walk
            self.explore_direction = -self.explore_direction
        allowed = [a for a in np.flatnonzero(mask) if a not in failed]
        return int(self.rng.choice(allowed if allowed else np.flatnonzero(mask)))

    def at_edge(self, platforms: list[Platform]) -> bool:
        current = next((p for p in platforms if abs(p.dy) < 1), None)
        if current is None:
            return False
        if self.explore_direction > 0:
            return current.right < EDGE_DISTANCE
        return current.left > -EDGE_DISTANCE

    def act(self, obs: np.ndarray, mask: np.ndarray) -> int:
        key, height = position_of(obs, self.screens)
        if self.previous is not None:
            previous_key, previous_action, previous_height = self.previous
            moved = previous_key[:2] != key[:2]
            if height <= previous_height + MIN_GAIN and (previous_action >= FIRST_JUMP or not moved):
                self.failed.setdefault(previous_key, set()).add(previous_action)
        action = self.choose(obs, mask, self.failed.get(key, set()))
        self.previous = (key, action, height)
        return action


AGENTS = {"random": RandomAgent, "heuristic": HeuristicAgent}
