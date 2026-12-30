import { useEffect, useState } from "react";
import NumberFlow from "@number-flow/react";
import {
  Activity,
  Clock3,
  CheckCircle2,
  MemoryStick,
  ArrowDownToLine,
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
export function Overview() {
  const [data, set] = useState<Sample>();
  const [samples, plot] = useState<{ at: number; rate: number }[]>([]);
  const [error, fail] = useState(false);
  useEffect(() => {
    let stop = false,
      timer: number,
      last = 0,
      time = 0;
    async function sample() {
      try {
        const next: Sample = await (await api("metrics")).json();
        if (stop) return;
        const now = performance.now();
        const rate = (Math.max(0, next.sent - last) * 8) / 1000 / (now - time);
        if (time)
          plot((old) => [
            ...old.filter((s) => now - s.at < 300000),
            { at: now, rate },
          ]);
        last = next.sent;
        time = now;
        set(next);
        fail(false);
      } catch {
        fail(true);
      }
      if (!stop) timer = window.setTimeout(sample, 2000);
    }
    sample();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, []);
  if (error) return <p>采样中断，正在重试</p>;
  if (!data) return <p>正在读取指标…</p>;
  const rates = samples.map((s) => s.rate);
  const first = samples[0]?.at ?? 0;
  const span = (samples.at(-1)?.at ?? 0) - first;
  const max = Math.max(0.01, ...rates);

  const duration = data.uptime;
  const time =
    duration >= 86400
      ? Math.floor(duration / 86400) +
        " 天 " +
        Math.floor((duration % 86400) / 3600) +
        " 小时"
      : duration >= 3600
        ? Math.floor(duration / 3600) +
          " 小时 " +
          Math.floor((duration % 3600) / 60) +
          " 分"
        : duration >= 60
          ? Math.floor(duration / 60) + " 分钟"
          : duration + " 秒";
  const points = rates
    .map((v, i) =>
      [
        ((samples[i].at - first) * 600) / Math.max(span, 1),
        94 - (v / max) * 88,
      ].join(","),
    )
    .join(" ");
  const items = [
    { icon: Activity, name: "活跃请求", value: data.active, unit: "" },
    {
      icon: CheckCircle2,
      name: "请求成功率",
      value: data.requests
        ? +((100 * data.success) / data.requests).toFixed(2)
        : null,
      unit: data.requests ? "%" : "",
    },
    {
      icon: MemoryStick,
      name: "堆内存",
      value: +(data.heap / 1048576).toFixed(1),
      unit: "MiB",
    },
    { icon: Clock3, name: "运行时间", value: time, unit: "" },
  ];
  return (
    <section className="telemetry">
      <div className="stats">
        {items.map(({ icon: Icon, name, value, unit }) => (
          <div key={name}>
            <small>
              <Icon size={16} />
              {name}
            </small>
            <h2>
              {typeof value === "number" ? (
                <NumberFlow value={value} />
              ) : (
                (value ?? "—")
              )}{" "}
              <small>{unit}</small>
            </h2>
          </div>
        ))}
      </div>
      <div className="traffic">
        <div className="line">
          <ArrowDownToLine size={17} />
          <strong>下行速率</strong>
          <small className="right">每 2 秒采样</small>
        </div>
        <div className="speed">
          <NumberFlow value={+(rates.at(-1) ?? 0).toFixed(2)} />{" "}
          <small>Mbps</small>
        </div>
        <div className="plot">
          {span > 0 && rates.some((v) => v > 0) ? (
            <svg
              viewBox="0 0 600 100"
              preserveAspectRatio="none"
              aria-label="最近五分钟下行速率"
            >
              <polygon
                points={`0,94 ${points} 600,94`}
                fill="currentColor"
                opacity=".09"
              />
              <polyline
                points={points}
                stroke="currentColor"
                strokeWidth="1.8"
                fill="none"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          ) : (
            <small>{span > 0 ? "暂无下行流量" : "正在采样…"}</small>
          )}
        </div>
        <div className="axis">
          <span>
            {span > 0 ? Math.round(span / 1000) + " 秒前" : "采样开始"}
          </span>
          <span>峰值 {Math.max(0, ...rates).toFixed(2)} Mbps</span>
          <span>现在</span>
        </div>
      </div>
      <div className="totals">
        <strong>自启动以来</strong>
        <div>
          <small>累计请求</small>
          <b>{data.requests.toLocaleString()}</b>
        </div>
        <div>
          <small>下行流量</small>
          <b>{(data.sent / 1048576).toFixed(2)} MiB</b>
        </div>
        <div>
          <small>失败请求</small>
          <b>{data.requests - data.success}</b>
        </div>
      </div>
    </section>
  );
}
