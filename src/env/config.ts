export type RewardVariant = 'progress' | 'potential' | 'newMax';

export type StartMode = 'bottom' | 'randomScreen';

export interface EnvConfig {
  jumpLevels: number;
  waitFrames: number;
  walkFrames: number;
  goalReward: number;
  stepCost: number;
  gamma: number;
  reward: RewardVariant;
  maxDecisions: number;
  noProgressLimit: number;
  maxMacroFrames: number;
  nearbyPlatforms: number;
  fallThreshold: number;
  start: StartMode;
}

export const DEFAULT_CONFIG: EnvConfig = {
  jumpLevels: 12,
  waitFrames: 10,
  walkFrames: 8,
  goalReward: 10,
  stepCost: 0.01,
  gamma: 0.99,
  reward: 'progress',
  maxDecisions: 2000,
  noProgressLimit: 200,
  maxMacroFrames: 1200,
  nearbyPlatforms: 5,
  fallThreshold: 26,
  start: 'bottom',
};

export function resolveConfig(partial: Partial<EnvConfig> = {}): EnvConfig {
  const config = { ...DEFAULT_CONFIG, ...partial };
  if (!Number.isInteger(config.jumpLevels) || config.jumpLevels < 1 || config.jumpLevels > 36) {
    throw new Error(`jumpLevels musi być liczbą całkowitą 1–36, jest ${config.jumpLevels}`);
  }
  return config;
}
