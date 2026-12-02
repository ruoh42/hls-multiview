import { app } from 'electron';
import { execFile } from 'node:child_process';
import os from 'node:os';

export type Pressure = 'high' | 'normal' | 'low';

const SAMPLE_MS = 5000;
const HIGH = { memAvailablePct: 15, cpuPct: 75 };
const LOW = { memAvailablePct: 30, cpuPct: 50 };
const CPU_HIGH_STREAK = 2;
const CRITICAL_PRESSURE = 4;
const CORES = os.availableParallelism() || 1;

function sysctl(names: string[]): Promise<(number | null)[]> {
  return new Promise((resolve) => {
    execFile('/usr/sbin/sysctl', ['-n', ...names], (err, out) => {
      const values = out.trim().split('\n').map(Number);
      resolve(names.map((_, i) => (err || values.length !== names.length || !Number.isFinite(values[i]) ? null : values[i])));
    });
  });
}

async function memoryStatus(): Promise<{ availablePct: number; pressureLevel: number }> {
  if (process.platform === 'darwin') {
    const [level, pressure] = await sysctl(['kern.memorystatus_level', 'kern.memorystatus_vm_pressure_level']);
    if (level !== null) return { availablePct: level, pressureLevel: pressure ?? 1 };
  }
  const info = process.getSystemMemoryInfo();
  const available = (info as { available?: number }).available ?? info.free;
  return { availablePct: (available / info.total) * 100, pressureLevel: 1 };
}

export class ResourceMonitor {
  private cpuHighStreak = 0;
  private timer: NodeJS.Timeout;

  constructor(private onSample: (pressure: Pressure) => void) {
    this.timer = setInterval(() => void this.tick(), SAMPLE_MS);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    const cpu = app.getAppMetrics().reduce((sum, m) => sum + m.cpu.percentCPUUsage, 0) / CORES;
    const { availablePct: mem, pressureLevel } = await memoryStatus();
    const critical = pressureLevel >= CRITICAL_PRESSURE;
    this.cpuHighStreak = cpu > HIGH.cpuPct ? this.cpuHighStreak + 1 : 0;
    const high = mem < HIGH.memAvailablePct || critical || this.cpuHighStreak >= CPU_HIGH_STREAK;
    const low = mem > LOW.memAvailablePct && !critical && cpu < LOW.cpuPct;
    this.onSample(high ? 'high' : low ? 'low' : 'normal');
  }
}
