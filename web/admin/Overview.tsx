import { useEffect, useState } from "react";
import NumberFlow from "@number-flow/react";
import useEmblaCarousel from "embla-carousel-react";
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
  const [slider] = useEmblaCarousel({ align: "start" });
  const [data, set] = useState<Sample>();
  const [rates, plot] = useState<number[]>([]);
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
        if (time) plot((old) => [...old.slice(-149), rate]);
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
  const max = Math.max(0.01, ...rates);
  return (
    <>
      <div className="line">
        <strong>实时下行</strong>
        <NumberFlow value={+(rates.at(-1) ?? 0).toFixed(2)} /> Mbps{" "}
        <small className="right">
          最近 150 次采样 · 累计 {(data.sent / 1048576).toFixed(1)} MiB
        </small>
      </div>
      <div className="chart">
        {rates.map((r, i) => (
          <i
            key={i}
            title={r.toFixed(3) + " Mbps"}
            style={{ height: Math.max(1, (r / max) * 100) + "%" }}
          />
        ))}
      </div>
      <div ref={slider} style={{ overflow: "hidden" }}>
        <div className="stats">
          {["活跃请求", "请求成功率", "Go 堆内存", "运行时间"].map(
            (name, i) => (
              <div key={name}>
                {name}
                <h2>
                  {i === 1 && !data.requests ? (
                    "—"
                  ) : (
                    <>
                      <NumberFlow
                        value={
                          [
                            data.active,
                            +(
                              (100 * data.success) /
                              (data.requests || 1)
                            ).toFixed(2),
                            +(data.heap / 1048576).toFixed(1),
                            data.uptime,
                          ][i]!
                        }
                      />
                      {["", " %", " MiB", " 秒"][i]}
                    </>
                  )}
                </h2>
              </div>
            ),
          )}
        </div>
      </div>
    </>
  );
}
