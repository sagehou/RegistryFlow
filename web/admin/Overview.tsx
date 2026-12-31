import { useEffect, useState } from "react";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { Activity, CheckCircle2, Clock3, MemoryStick, Pause, Play } from "lucide-react";
import { api } from "./api";

type Sample = { active: number; requests: number; success: number; heap: number; sent: number; uptime: number };

function formatBytes(bytes: number) {
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(2)} GiB`;
  return `${(bytes / 1048576).toFixed(1)} MiB`;
}
function formatUptime(seconds: number) {
  if (seconds >= 86400) return `${Math.floor(seconds / 86400)}天 ${Math.floor((seconds % 86400) / 3600)}时`;
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}时 ${Math.floor((seconds % 3600) / 60)}分`;
  if (seconds >= 60) return `${Math.floor(seconds / 60)}分 ${Math.floor(seconds % 60)}秒`;
  return `${Math.floor(seconds)}秒`;
}

export function Overview() {
  const [data, set] = useState<Sample>();
  const [samples, plot] = useState<{ at: number; rate: number }[]>([]);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (paused) return;
    let stop = false, timer: number, last = 0, time = 0;
    async function sample() {
      try {
        const next: Sample = await (await api("metrics")).json();
        if (stop) return;
        const now = performance.now();
        const rate = time > 0 ? (Math.max(0, next.sent - last) * 8) / 1000 / Math.max(1, now - time) : 0;
        if (time) plot((old) => [...old.filter((s) => now - s.at < 300000), { at: now, rate }].slice(-150));
        last = next.sent; time = now;
        set(next); setError(false);
      } catch {
        if (!stop) setError(true);
      }
      if (!stop) timer = window.setTimeout(sample, 2000);
    }
    sample();
    return () => { stop = true; clearTimeout(timer); };
  }, [paused]);

  if (!data) {
    return <div className="py-16 text-center muted text-sm">{error ? "指标暂时不可用，正在重试…" : "加载指标中…"}</div>;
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

  const cards = [
    { icon: Activity, label: "活跃请求", value: <NumberFlow value={data.active} /> },
    { icon: CheckCircle2, label: "成功率", value: data.requests ? <><NumberFlow value={+(100 * data.success / data.requests).toFixed(2)} format={{ maximumFractionDigits: 2 }} /><small>%</small></> : "—" },
    { icon: MemoryStick, label: "堆内存", value: <><NumberFlow value={+(data.heap / 1048576).toFixed(1)} format={{ maximumFractionDigits: 1 }} /><small>MiB</small></> },
    { icon: Clock3, label: "运行时长", value: <span style={{ fontSize: 22 }}>{formatUptime(data.uptime)}</span> },
  ];

  return (
    <section className="stack" aria-label="运行指标">
      <NumberFlowGroup>
        <div className="stat-grid">
          {cards.map((c) => (
            <div key={c.label} className="card stat-card">
              <div className="stat-label"><c.icon size={14} /><span>{c.label}</span></div>
              <div className="stat-value">{c.value}</div>
            </div>
          ))}
        </div>

        <div className="metrics-grid">
          <div className="card traffic-box">
            <div className="traffic-top">
              <div className="speed-val">
                <NumberFlow value={+current.toFixed(2)} format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} />
                <small>Mbps</small>
              </div>
              <button type="button" className="icon-btn bordered sm" aria-label={paused ? "继续采样" : "暂停采样"} title={paused ? "继续" : "暂停"} onClick={() => setPaused(!paused)}>
                {paused ? <Play size={12} /> : <Pause size={12} />}
              </button>
            </div>
            <div className="plot" role="img" aria-label={`当前下行速率 ${current.toFixed(2)} Mbps`}>
              {span > 0 && rates.some((v) => v > 0) ? (
                <svg viewBox="0 0 720 160" preserveAspectRatio="none" aria-hidden="true">
                  <defs>
                    <linearGradient id="rf-area" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
                      <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
                    </linearGradient>
                  </defs>
                  <polygon points={`0,150 ${points} 720,150`} fill="url(#rf-area)" />
                  <polyline points={points} stroke="var(--accent)" strokeWidth="1.8" fill="none" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
                </svg>
              ) : (
                <span className="plot-empty">{paused ? "采样已暂停" : "暂无下行流量"}</span>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h2>累计统计</h2></div>
            <dl className="totals-list">
              <div><dt>累计请求</dt><dd><NumberFlow value={data.requests} format={{ useGrouping: true }} /></dd></div>
              <div><dt>失败请求</dt><dd><NumberFlow value={Math.max(0, data.requests - data.success)} /></dd></div>
              <div><dt>下行流量</dt><dd>{formatBytes(data.sent)}</dd></div>
            </dl>
          </div>
        </div>
      </NumberFlowGroup>
    </section>
  );
}
