import { useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { guide, sample } from "../shared/clients";

function address(host: string) {
  if (host === "localhost" || host === "127.0.0.1")
    return "http://" + host + ":5500";
  return "https://" + host;
}
export function ClientGuide({
  id,
  shared,
  dedicated,
}: {
  id: string;
  shared: string[];
  dedicated: string[];
}) {
  const hosts = [...new Set([...shared, ...dedicated])].filter(Boolean);
  const [endpoint, choose] = useState(() =>
    address(
      hosts.find((h) => h !== "localhost" && h !== "127.0.0.1") ||
        hosts[0] ||
        "",
    ),
  );
  const [name, edit] = useState(sample(id));
  const [index, select] = useState(0);
  let url: URL | undefined;
  try {
    url = new URL(endpoint);
  } catch {}
  const valid =
    url &&
    hosts.includes(url.hostname) &&
    ["https:", "http:"].includes(url.protocol) &&
    !url.username &&
    !url.password &&
    url.pathname === "/" &&
    !url.search &&
    !url.hash;
  const config =
    valid && url ? guide(id, shared.includes(url.hostname), url, name) : null;
  const tool = config?.tools[index];
  if (!hosts.length) return <p>请先配置业务入口。</p>;
  return (
    <section className="client">
      <h3>客户端配置</h3>
      <label>
        业务地址（请核对协议与端口）
        <input
          list="business-hosts"
          value={endpoint}
          onChange={(e) => choose(e.target.value)}
        />
      </label>
      <datalist id="business-hosts">
        {hosts.map((h) => (
          <option key={h} value={address(h)} />
        ))}
      </datalist>
      <div>
        {hosts.map((h) => (
          <button key={h} onClick={() => choose(address(h))}>
            {h}
          </button>
        ))}
      </div>
      <label>
        镜像名称
        <input value={name} onChange={(e) => edit(e.target.value)} />
      </label>
      {!config || !tool ? (
        <small>请填写已配置的业务域名，例如 {address(hosts[0]!)}</small>
      ) : !config.valid ? (
        <small>请输入有效镜像路径。</small>
      ) : (
        <>
          <select
            aria-label="客户端"
            value={index}
            onChange={(e) => select(+e.target.value)}
          >
            {config.tools.map((item, i) => (
              <option key={i} value={i}>
                {item.label}
              </option>
            ))}
          </select>
          <p>{tool.note}</p>
          {!config.tls && <p>远程客户端建议使用 HTTPS。</p>}
          {tool.blocks.map((b) => (
            <div key={b.title}>
              <small>{b.title}</small>
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(b.code);
                    toast.success("已复制");
                  } catch {
                    toast.error("请手动复制");
                  }
                }}
              >
                <Copy />
                复制
              </button>
              <pre>{b.code}</pre>
            </div>
          ))}
          {tool.after && <p>{tool.after}</p>}
        </>
      )}
    </section>
  );
}
