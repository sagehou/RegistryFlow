import { useId, useState } from "react";
import { Check, Copy, Terminal } from "lucide-react";
import { toast } from "sonner";
import { guide, sample } from "../shared/clients";

function address(host: string) {
  if (host === "localhost" || host === "127.0.0.1") return "http://" + host + ":5500";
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
  const listId = useId();
  const [endpoint, choose] = useState(() =>
    address(hosts.find((h) => h !== "localhost" && h !== "127.0.0.1") || hosts[0] || ""),
  );
  const [name, edit] = useState(sample(id));
  const [index, select] = useState(0);
  const [copied, setCopied] = useState("");

  let url: URL | undefined;
  try {
    url = new URL(endpoint);
  } catch {
    url = undefined;
  }
  const valid =
    url &&
    hosts.includes(url.hostname) &&
    ["https:", "http:"].includes(url.protocol) &&
    !url.username &&
    !url.password &&
    url.pathname === "/" &&
    !url.search &&
    !url.hash;
  const config = valid && url ? guide(id, shared.includes(url.hostname), url, name) : null;
  const tool = config?.tools[index];

  if (!hosts.length) {
    return (
      <section className="client-guide">
        <h3>客户端配置</h3>
        <p className="muted-text">请先配置共享入口或此仓库的独立业务域名。</p>
      </section>
    );
  }

  return (
    <section className="client-guide" aria-labelledby={`${listId}-title`}>
      <h3 id={`${listId}-title`}><Terminal size={15} /> 客户端配置预览</h3>
      <div className="field">
        <label htmlFor={`${listId}-endpoint`}>业务访问地址</label>
        <input
          id={`${listId}-endpoint`}
          list={listId}
          value={endpoint}
          onChange={(e) => choose(e.target.value)}
          spellCheck={false}
          autoComplete="off"
        />
        <datalist id={listId}>
          {hosts.map((h) => <option key={h} value={address(h)} />)}
        </datalist>
        <div className="chip-row">
          {hosts.map((h) => (
            <button key={h} type="button" className={`chip ${endpoint === address(h) ? "active" : ""}`} onClick={() => choose(address(h))}>
              {h}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${listId}-name`}>镜像路径</label>
        <input id={`${listId}-name`} value={name} onChange={(e) => edit(e.target.value)} spellCheck={false} autoComplete="off" />
      </div>

      {!config || !tool ? (
        <p className="field-hint">请填写上方已配置的业务域名，例如 {address(hosts[0]!)}</p>
      ) : !config.valid ? (
        <p className="field-error">请输入有效的镜像路径。</p>
      ) : (
        <>
          <div className="field">
            <label htmlFor={`${listId}-tool`}>客户端工具</label>
            <select id={`${listId}-tool`} value={index} onChange={(e) => select(+e.target.value)}>
              {config.tools.map((item, i) => (
                <option key={item.label} value={i}>{item.label}</option>
              ))}
            </select>
          </div>
          <p className="muted-text small-text">{tool.note}</p>
          {!config.tls && <p className="callout callout-warning small-text">远程客户端建议使用 HTTPS。</p>}
          {tool.blocks.map((b) => (
            <div key={b.title} className="code-box">
              <div className="code-box-head">
                <span>{b.title}</span>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(b.code);
                      setCopied(b.code);
                      setTimeout(() => setCopied((c) => (c === b.code ? "" : c)), 1600);
                      toast.success("命令已复制");
                    } catch {
                      toast.error("剪贴板不可用，请手动选择复制");
                    }
                  }}
                >
                  {copied === b.code ? <Check size={13} /> : <Copy size={13} />}
                  {copied === b.code ? "已复制" : "复制"}
                </button>
              </div>
              <pre tabIndex={0}>{b.code}</pre>
            </div>
          ))}
          {tool.after && <p className="muted-text small-text">{tool.after}</p>}
        </>
      )}
    </section>
  );
}
