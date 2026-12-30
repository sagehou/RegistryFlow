// Brand assets from Iconify Logos (gilbarbara/logos), with original brand colors.
import google from "./google-cloud.svg";
import quay from "./quay.svg";
import microsoft from "./microsoft-icon.svg";
import { useState } from "react";
import { getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { DndContext, closestCenter } from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Box, Copy, ChevronRight, Globe, X } from "lucide-react";
import { toast } from "sonner";
import { siGithub, siDocker, siKubernetes } from "simple-icons";
import type { Config, Registry } from "./api";
const names: Record<string, string> = {
  "docker.io": "Docker Hub",
  "ghcr.io": "GHCR",
  "quay.io": "Quay",
  "mcr.microsoft.com": "Microsoft",
  "registry.k8s.io": "Kubernetes",
  "gcr.io": "Google Cloud",
};
function Brand({ id }: { id: string }) {
  const icon = {
    "docker.io": siDocker,
    "ghcr.io": siGithub,
    "registry.k8s.io": siKubernetes,
  }[id];
  const image = {
    "mcr.microsoft.com": microsoft,
    "quay.io": quay,
    "gcr.io": google,
  }[id];
  return (
    <span className="brand">
      {icon ? (
        <svg viewBox="0 0 24 24">
          <path fill={"#" + icon.hex} d={icon.path} />
        </svg>
      ) : image ? (
        <img alt="" width="24" height="24" src={image} />
      ) : (
        <Box />
      )}
      {names[id] || id}
    </span>
  );
}
function Row({
  id,
  reg,
  edit,
  compact,
  enabled,
}: {
  id: string;
  reg: Registry;
  edit: () => void;
  compact: boolean;
  enabled: boolean;
}) {
  const { setNodeRef, transform, attributes, listeners } = useSortable({
    id,
    disabled: compact,
  });
  return (
    <tr
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform) }}
      onClick={edit}
    >
      <td>
        {!compact && (
          <button
            {...attributes}
            {...listeners}
            onClick={(e) => e.stopPropagation()}
            aria-label="调整显示顺序"
            style={{ touchAction: "none" }}
          >
            <GripVertical size={15} />
          </button>
        )}
        <button>
          <Brand id={id} />
        </button>
      </td>
      <td>{reg.upstream}</td>
      <td>
        <span className={reg.enabled && enabled ? "badge on" : "badge"}>
          {!reg.enabled ? "已禁用" : enabled ? "已启用" : "模块已停用"}
        </span>
      </td>
    </tr>
  );
}
export function Registries({
  cfg,
  compact,
  save,
  locked,
  open,
}: {
  cfg: Config;
  compact: boolean;
  save: (patch: Partial<Config>) => void;
  locked: boolean;
  open: () => void;
}) {
  const [order, reorder] = useState(
    () => localStorage.getItem("order")?.split(",") || [],
  );
  const [id, select] = useState("");
  const [filter, search] = useState("");
  const [draft, set] = useState<Registry>();
  const all = Object.keys(cfg.registries || {});
  const ids = [
    ...new Set([...order.filter((k) => all.includes(k)), ...all]),
  ].filter((k) => (k + names[k]).toLowerCase().includes(filter.toLowerCase()));
  const table = useReactTable({
    data: ids,
    autoResetPageIndex: false,
    columns: [{ accessorFn: (k) => k, id: "id" }],
    getCoreRowModel: getCoreRowModel(),
  });
  const shared = id === "shared";
  const hosts = draft?.hosts || [];
  return (
    <section className="catalog">
      <div className="line">
        <h3>
          {compact ? "镜像仓库" : "仓库列表"} <small>{all.length}</small>
        </h3>
        {compact ? (
          <button className="right" onClick={open}>
            管理仓库 <ChevronRight />
          </button>
        ) : (
          <input
            className="right"
            placeholder="搜索仓库"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
        )}
      </div>
      {!compact && (
        <button
          onClick={() => {
            select("shared");
            set({
              hosts: cfg.sharedHosts,
              enabled: true,
              upstream: "",
              authHost: "",
              authType: "",
            });
          }}
        >
          <Globe />
          共享入口 <b>{cfg.sharedHosts?.join(", ") || "未配置"}</b>
          <span className="right">编辑</span>
        </button>
      )}
      <DndContext
        collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => {
          if (!over || filter) return;
          const next = arrayMove(
            ids,
            ids.indexOf(String(active.id)),
            ids.indexOf(String(over.id)),
          );
          reorder(next);
          localStorage.setItem("order", next.join(","));
        }}
      >
        <SortableContext items={ids}>
          <div className="wrap">
            <table>
              <thead>
                <tr>
                  <th>仓库</th>
                  <th>上游地址</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {table.getRowModel().rows.map(({ original: k }) => (
                  <Row
                    key={k}
                    id={k}
                    compact={compact || !!filter}
                    enabled={cfg.modules.registry}
                    reg={cfg.registries[k]}
                    edit={() => {
                      if (compact) return open();
                      select(k);
                      set(cfg.registries[k]);
                    }}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </SortableContext>
      </DndContext>
      {draft && (
        <div
          className="shade"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) set(undefined);
          }}
        >
          <aside role="dialog" aria-label="编辑镜像仓库">
            <button
              className="close"
              aria-label="关闭"
              onClick={() => set(undefined)}
            >
              <X />
            </button>
            <h2>{shared ? "共享入口" : "编辑镜像仓库"}</h2>
            <fieldset disabled={locked}>
              {!shared && (
                <>
                  <div className="line">
                    <Brand id={id} />
                    <label className="right">
                      启用{" "}
                      <input
                        type="checkbox"
                        role="switch"
                        checked={draft.enabled}
                        onChange={(e) =>
                          set({ ...draft, enabled: e.target.checked })
                        }
                      />
                    </label>
                  </div>
                  {(["upstream", "authHost", "authType"] as const).map(
                    (k, i) => (
                      <label key={k}>
                        {["上游地址", "认证地址", "认证方式"][i]}
                        <input
                          value={draft[k]}
                          onChange={(e) =>
                            set({ ...draft, [k]: e.target.value })
                          }
                        />
                      </label>
                    ),
                  )}
                </>
              )}
              <label>
                {shared ? "共享域名" : "独立域名"}（逗号分隔）
                <input
                  value={hosts.join(",")}
                  onChange={(e) =>
                    set({ ...draft, hosts: e.target.value.split(",") })
                  }
                />
              </label>
            </fieldset>
            {!shared && (
              <>
                <h3>拉取示例</h3>
                {[
                  ...cfg.sharedHosts.map((h) => h + "/" + id),
                  ...hosts.filter(Boolean),
                ].map((h) => (
                  <button
                    key={h}
                    onClick={() =>
                      navigator.clipboard
                        .writeText(h + "/org/app")
                        .then(() => toast.success("已复制"))
                        .catch(() => toast.error("请手动复制"))
                    }
                  >
                    {h}/org/app <Copy size={14} />
                  </button>
                ))}
              </>
            )}
            <footer>
              <button onClick={() => set(undefined)}>取消</button>
              <button
                className="primary"
                disabled={locked}
                onClick={() => {
                  const values = hosts.map((x) => x.trim()).filter(Boolean);
                  save(
                    shared
                      ? { sharedHosts: values }
                      : { registries: { [id]: { ...draft, hosts: values } } },
                  );
                }}
              >
                保存并应用
              </button>
            </footer>
          </aside>
        </div>
      )}
    </section>
  );
}
