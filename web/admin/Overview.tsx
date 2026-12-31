import { useEffect, useId, useState } from "react";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import {
  Activity,
  Clock3,
  CheckCircle2,
  MemoryStick,
  ArrowDownToLine,
  Pause,
  Play,
} from "lucide-react";
import { api } from "./api";

type Sample = {
  active: number;
  requests: number;
  success: number;
  heap: number;
  sent: number;
  uptime: number;
};

function formatBytes(bytes: number) {
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(2)} GiB`;
  return `${(bytes / 1048576).toFixed(1)} MiB`;
}

export function Overview({ version }: { version: string }) {
  const [data, set] = useState<Sample>();
  const [samples, plot] = useState<{ at: number; rate: number }[]>([]);
  const [error, fail] = useState(false);
  const [paused, setPaused] = useState(false);
  const [showData, setShowData] = useState(false);
  const titleId = useId();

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
        if (time) {
          plot((old) => [...old.filter((s) => now - s.at < 300000), { at: now, rate }].slice(-150));
        }
        last = next.sent;
        time = now;
        set(next);
        fail(false);
      } catch {
        if (!stop) fail(true);
      }
      if (!stop) timer = window.setTimeout(sample, 2000);
    }
    sample();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [paused]);

  if (error && !data) {
    return (
      <section className="card overview-state" aria-live="polite">
        <Activity size={20} />
        <p>指标采样暂时中断，正在自动重试…</p>
      </section>
    );
  }
  if (!data) {
    return (
      <section className="card overview-state" aria-label="正在加载指标">
        <div className="skeleton-line" />
        <div className="skeleton-line short" />
      </section>
    );
  }

  const rates = samples.map((s) => s.rate);
  const first = samples[0]?.at ?? 0;
  const lastAt = samples.at(-1)?.at ?? 0;
  const span = lastAt - first;
  const max = Math.max(0.1, ...rates);
  const peak = Math.max(0, ...rates);
  const current = rates.at(-1) ?? 0;

  const duration = data.uptime;
  let uptimeText = `${Math.floor(duration)} 秒`;
  if (duration >= 86400) uptimeText = `${Math.floor(duration / 86400)} 天 ${Math.floor((duration % 86400) / 3600)} 小时`;
  else if (duration >= 3600) uptimeText = `${Math.floor(duration / 3600)} 小时 ${Math.floor((duration % 3600) / 60)} 分`;
  else if (duration >= 60) uptimeText = `${Math.floor(duration / 60)} 分钟`;

  const coords = samples.map((v, i) => {
    const x = span > 0 ? ((v.at - first) / span) * 720 : 720;
    const y = 150 - (v.rate / max) * 126 - 8;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const points = coords.join(" ");

  const items = [
    { icon: Activity, name: "活跃请求", value: data.active, unit: "", note: "正在处理的连接" },
    {
      icon: CheckCircle2,
      name: "请求成功率",
      value: data.requests ? +((100 * data.success) / data.requests).toFixed(2) : null,
      unit: data.requests ? "%" : "",
      note: data.requests ? `${(data.requests - data.success).toLocaleString()} 次失败` : "暂无请求记录",
    },
    { icon: MemoryStick, name: "堆内存", value: +(data.heap / 1048576).toFixed(1), unit: "MiB", note: "Go 进程堆分配" },
    { icon: Clock3, name: "运行时间", value: uptimeText, unit: "", note: `版本 ${version}` },
  ];

  return (
    <section className="telemetry" aria-labelledby={titleId}>
      <h2 id={titleId} className="visually-hidden">实时运行指标</h2>
      <NumberFlowGroup>
        <div className="stat-grid">
          {items.map(({ icon: Icon, name, value, unit, note }, i) => (
            <article key={name} className="card stat-card" style={{ "--stagger": `${i * 40}ms` } as React.CSSProperties}>
              <div className="stat-label">
                <Icon size={15} />
                <span>{name}</span>
              </div>
              <div className="stat-value">
                {typeof value === "number" ? (
                  <NumberFlow value={value} format={{ maximumFractionDigits: name === "请求成功率" ? 2 : 1 }} />
                ) : (
                  <span>{value ?? "—"}</span>
                )}
                {unit && <span className="stat-unit">{unit}</span>}
              </div>
              <p className="stat-note">{note}</p>
            </article>
          ))}
        </div>

        <div className="overview-grid">
          <article className="card traffic-card">
            <div className="card-head">
              <div>
                <h3>下行吞吐</h3>
                <p className="muted-text">每 2 秒采样一次，保留最近 5 分钟曲线</p>
              </div>
              <button
                type="button"
                className={`btn btn-secondary btn-sm ${paused ? "is-active" : ""}`}
                onClick={() => setPaused(!paused)}
              >
                {paused ? <Play size={13} /> : <Pause size={13} />}
                {paused ? "恢复采样" : "暂停实时曲线"}
              </button>
            </div>

            <div className="traffic-body">
              <div className="traffic-kpi">
                <span className="muted-text">当前下行速率</span>
                <div className="speed-value">
                  <NumberFlow value={+current.toFixed(2)} format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} />
                  <small>Mbps</small>
                </div>
                <span className="peak-pill">窗口峰值 {peak.toFixed(2)} Mbps</span>
              </div>

              <figure className="chart-figure">
                <div className="plot" role="img" aria-label={`最近 ${Math.round(span / 1000)} 秒下行速率，当前 ${current.toFixed(2)} Mbps，峰值 ${peak.toFixed(2)} Mbps`}>
                  {span > 0 && rates.some((v) => v > 0) ? (
                    <svg viewBox="0 0 720 160" preserveAspectRatio="none" aria-hidden="true">
                      <defs>
                        <linearGradient id="rf-area" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
                          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
                        </linearGradient>
                      </defs>
                      <polygon points={`0,150 ${points} 720,150`} fill="url(#rf-area)" />
                      <polyline points={points} stroke="var(--accent)" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
                    </svg>
                  ) : (
                    <span className="chart-empty">{paused ? "采样已暂停" : span > 0 ? "当前窗口内暂无下行流量" : "正在积累采样数据…"}</span>
                  )}
                </div>
                <figcaption className="chart-axis">
                  <span>{span > 0 ? `${Math.round(span / 1000)} 秒前` : "采样起点"}</span>
                  <button type="button" className="link-btn" onClick={() => setShowData(!showData)} aria-expanded={showData}>
                    {showData ? "收起数据表" : "查看采样数据表"}
                  </button>
                  <span>{paused ? "已暂停" : "现在"}</span>
                </figcaption>
              </figure>
            </div>

            {showData && (
              <div className="table-scroll compact-table-wrap" tabIndex={0} role="region" aria-label="最近吞吐采样数据">
                <table className="data-table compact-table">
                  <thead>
                    <tr><th scope="col">采样序号</th><th scope="col">距首次采样</th><th scope="col">下行速率</th></tr>
                  </thead>
                  <tbody>
                    {samples.slice(-15).reverse().map((s) => (
                      <tr key={s.at}>
                        <td className="mono">{Math.round((s.at - first) / 2000) + 1}</td>
                        <td className="mono">{((s.at - first) / 1000).toFixed(1)} s</td>
                        <td className="mono">{s.rate.toFixed(2)} Mbps</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>

          <aside className="card totals-card">
            <h3>进程累计统计</h3>
            <p className="muted-text">自本次启动以来，重启后归零</p>
            <dl className="totals-list">
              <div>
                <dt>累计请求</dt>
                <dd><NumberFlow value={data.requests} format={{ useGrouping: true }} /></dd>
              </div>
              <div>
                <dt>成功响应</dt>
                <dd><NumberFlow value={data.success} format={{ useGrouping: true }} /></dd>
              </div>
              <div>
                <dt>下行流量</dt>
                <dd>{formatBytes(data.sent)}</dd>
              </div>
              <div>
                <dt>失败请求</dt>
                <dd className={data.requests - data.success > 0 ? "danger-text" : ""}>
                  <NumberFlow value={Math.max(0, data.requests - data.success)} />
                </dd>
              </div>
            </dl>
            <div className="totals-footer">
              <ArrowDownToLine size={14} />
              <span>指标仅在内存中统计，不落盘</span>
            </div>
          </aside>
        </div>
      </NumberFlowGroup>
    </section>
  );
}
