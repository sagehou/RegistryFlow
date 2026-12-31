import { useEffect, useState } from "react";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { Pause, Play } from "lucide-react";
import { api } from "./api";

type Sample = { active: number; requests: number; success: number; heap: number; sent: number; uptime: number };

function formatBytes(bytes: number) {
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(2)} GiB`;
  return `${(bytes / 1048576).toFixed(1)} MiB`;
}

function formatUptime(seconds: number) {
  if (seconds >= 86400) return `${Math.floor(seconds / 86400)} 天 ${Math.floor((seconds % 86400) / 3600)} 小时`;
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)} 小时 ${Math.floor((seconds % 3600) / 60)} 分`;
  if (seconds >= 60) return `${Math.floor(seconds / 60)} 分钟`;
  return `${Math.floor(seconds)} 秒`;
}

export function Overview() {
  const [data, set] = useState<Sample>();
  const [samples, plot] = useState<{ at: number; rate: number }[]>([]);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (paused) return;
    let stop = false;
    let timer: number;
    let last = 0;
    let time = 0;
    async function sample() {
      try {
        const next: Sample = await (await api("metrics")).json();
        if (stop) return;
        const now = performance.now();
        const rate = time > 0 ? (Math.max(0, next.sent - last) * 8) / 1000 / Math.max(1, now - time) : 0;
        if (time) plot((old) => [...old.filter((s) => now - s.at < 300000), { at: now, rate }].slice(-150));
        last = next.sent;
        time = now;
        set(next);
        setError(false);
      } catch {
        if (!stop) setError(true);
      }
      if (!stop) timer = window.setTimeout(sample, 2000);
    }
    sample();
    return () => { stop = true; clearTimeout(timer); };
  }, [paused]);

  if (!data) {
    return <div className="py-16 text-center text-sm" style={{ color: "var(--muted)" }}>{error ? "指标采样暂时不可用，重试中…" : "正在读取指标…"}</div>;
  }

  const rates = samples.map((s) => s.rate);
  const first = samples[0]?.at ?? 0;
  const span = (samples.at(-1)?.at ?? 0) - first;
  const max = Math.max(0.1, ...rates);
  const current = rates.at(-1) ?? 0;
  const points = samples.map((v, i) => {
    const x = span > 0 ? ((v.at - first) / span) * 720 : 720;
    const y = 150 - (v.rate / max) * 126 - 8;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");

  const stats = [
    { label: "活跃请求", value: <NumberFlow value={data.active} /> },
    { label: "成功率", value: data.requests ? <><NumberFlow value={+(100 * data.success / data.requests).toFixed(2)} format={{ maximumFractionDigits: 2 }} /><small>%</small></> : "—" },
    { label: "内存", value: <><NumberFlow value={+(data.heap / 1048576).toFixed(1)} format={{ maximumFractionDigits: 1 }} /><small>MiB</small></> },
    { label: "运行时间", value: <span className="text-xl">{formatUptime(data.uptime)}</span> },
  ];

  return (
    <section className="overview-clean" aria-label="运行指标">
      <NumberFlowGroup>
        <div className="stats-clean-row">
          {stats.map((s) => (
            <div key={s.label} className="stat-clean-item">
              <span className="stat-clean-label">{s.label}</span>
              <div className="stat-clean-value">{s.value}</div>
            </div>
          ))}
        </div>

        <div className="metrics-clean-grid">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight"><NumberFlow value={+current.toFixed(2)} format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} /></span>
                <span className="text-xs" style={{ color: "var(--muted)" }}>Mbps</span>
              </div>
              <button type="button" className="icon-btn small" aria-label={paused ? "继续采样" : "暂停采样"} title={paused ? "继续" : "暂停"} onClick={() => setPaused(!paused)}>
                {paused ? <Play size={14} /> : <Pause size={14} />}
              </button>
            </div>
            <div className="plot mt-3" role="img" aria-label={`当前下行速率 ${current.toFixed(2)} Mbps`}>
              {span > 0 && rates.some((v) => v > 0) ? (
                <svg viewBox="0 0 720 160" preserveAspectRatio="none" aria-hidden="true">
                  <defs>
                    <linearGradient id="rf-area" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.2" />
                      <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <polygon points={`0,150 ${points} 720,150`} fill="url(#rf-area)" />
                  <polyline points={points} stroke="var(--accent)" strokeWidth="1.8" fill="none" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
                </svg>
              ) : (
                <span className="chart-empty">{paused ? "已暂停" : "暂无流量"}</span>
              )}
            </div>
          </div>

          <dl className="totals-clean-list">
            <div><dt>累计请求</dt><dd><NumberFlow value={data.requests} /></dd></div>
            <div><dt>失败</dt><dd><NumberFlow value={Math.max(0, data.requests - data.success)} /></dd></div>
            <div><dt>下行流量</dt><dd>{formatBytes(data.sent)}</dd></div>
          </dl>
        </div>
      </NumberFlowGroup>
    </section>
  );
}
