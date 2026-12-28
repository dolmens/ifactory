export type SimulationModule = "SCADA" | "MES" | "ERP";

const DEFAULT_INTERVALS_MS: Record<SimulationModule, number> = {
  SCADA: 1_000,
  MES: 2_000,
  ERP: 30_000
};

function parseInterval(value: string | undefined): number | null {
  if (value === undefined || value.trim() === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.floor(parsed);
}

/**
 * 返回模块自动仿真的最小间隔。
 * 0 表示显式关闭该模块的请求驱动仿真。
 */
export function getSimulationIntervalMs(module: SimulationModule): number {
  const specific = parseInterval(process.env[`${module}_TICK_INTERVAL_MS`]);
  if (specific !== null) return specific;

  const global = parseInterval(process.env.SIMULATION_TICK_INTERVAL_MS);
  if (global !== null) return global;

  return DEFAULT_INTERVALS_MS[module];
}

export function isSimulationEnabled(module: SimulationModule): boolean {
  if (getSimulationIntervalMs(module) === 0) return false;

  const explicit = process.env.DEMO_AUTO_SIMULATION?.trim().toLowerCase();
  if (explicit === "true" || explicit === "1") return true;
  if (explicit === "false" || explicit === "0") return false;

  // 未显式配置时保留原有部署安全默认值：本地开发开启，Vercel/生产关闭。
  return !process.env.VERCEL && process.env.NODE_ENV !== "production";
}
