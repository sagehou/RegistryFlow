// Brand assets from Iconify Logos (gilbarbara/logos), with original brand colors.
import google from "./google-cloud.svg";
import quay from "./quay.svg";
import microsoft from "./microsoft-icon.svg";
import { useMemo, useState } from "react";
import {
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowUpDown, ChevronRight, GripVertical, Layers, Search, SlidersHorizontal } from "lucide-react";
import { ClientGuide } from "./ClientGuide";
import { Modal } from "./Modal";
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

export function RegistryBrand({ id, iconOnly = false }: { id: string; iconOnly?: boolean }) {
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
    <span className={`reg-brand ${iconOnly ? "icon-only" : ""}`}>
      <span className="brand-icon">
        {icon ? (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path fill={"#" + icon.hex} d={icon.path} />
          </svg>
        ) : image ? (
          <img alt="" width="20" height="20" src={image} />
        ) : (
          <Layers size={18} />
        )}
      </span>
      {!iconOnly && <span className="reg-name">{names[id] || id}</span>}
    </span>
  );
}

type RowProps = {
  id: string;
  reg: Registry;
  compact: boolean;
  enabled: boolean;
  selected: boolean;
  onSelect: () => void;
};

function SortableRow({ id, reg, compact, enabled, selected, onSelect }: RowProps) {
  const { setNodeRef, transform, transition, attributes, listeners, isDragging } = useSortable({
    id,
    disabled: compact,
  });
  const active = reg.enabled && enabled;
  return (
    <tr
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
      }}
      className={`${selected ? "row-selected" : ""} ${isDragging ? "row-dragging" : ""}`}
      onClick={onSelect}
    >
      <td className="drag-cell">
        {!compact ? (
          <button
            type="button"
            {...attributes}
            {...listeners}
            className="drag-handle"
            onClick={(e) => e.stopPropagation()}
            aria-label={`调整 ${names[id] || id} 的显示顺序`}
          >
            <GripVertical size={15} />
          </button>
        ) : (
          <span className="drag-spacer" />
        )}
        <button type="button" className="brand-button" onClick={(e) => { e.stopPropagation(); onSelect(); }}>
          <RegistryBrand id={id} />
          <span className="reg-host-sub mono">{id}</span>
        </button>
      </td>
      <td className="mono upstream-cell">{reg.upstream}</td>
      <td className="hosts-cell mono">{reg.hosts?.length ? reg.hosts.join(", ") : "—"}</td>
      <td className="status-cell">
        <span className={`status-tag ${active ? "is-on" : "is-off"}`}>
          <span className="status-tag-dot" />
          {!reg.enabled ? "已停用" : active ? "运行中" : "模块已关"}
        </span>
      </td>
      <td className="chevron-cell"><ChevronRight size={15} /></td>
    </tr>
  );
}

export function Registries({
  cfg,
  compact,
  save,
  locked,
  open,
  staleNotice = false,
}: {
  cfg: Config;
  compact: boolean;
  save: (patch: Partial<Config>) => void;
  locked: boolean;
  open: () => void;
  staleNotice?: boolean;
}) {
  const [order, reorder] = useState<string[]>(() => localStorage.getItem("order")?.split(",").filter(Boolean) || []);
  const [id, select] = useState("");
  const [filter, search] = useState("");
  const [draft, setDraft] = useState<Registry>();
  const [dirty, setDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([]);
  const all = Object.keys(cfg.registries || {});
  const enabledCount = all.filter((k) => cfg.registries[k].enabled && cfg.modules.registry).length;

  const ids = useMemo(
    () =>
      [...new Set([...order.filter((k) => all.includes(k)), ...all])].filter((k) =>
        (k + " " + (names[k] || "") + " " + cfg.registries[k].upstream).toLowerCase().includes(filter.toLowerCase()),
      ),
    [order, all.join("|"), filter, cfg.registries],
  );

  type TableRow = { key: string };
  const tableData = useMemo(() => ids.map((key) => ({ key })), [ids]);
  const columns = useMemo<ColumnDef<TableRow>[]>(
    () => [{ accessorFn: (row) => names[row.key] || row.key, id: "name" }],
    [],
  );
  const table = useReactTable({
    data: tableData,
    state: { sorting },
    onSortingChange: setSorting,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const rows = table.getRowModel().rows.map(({ original }) => original.key);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const shared = id === "shared";
  const hosts = draft?.hosts || [];
  const editorDirty = dirty;

  function closeEditor() {
    if (editorDirty) {
      setConfirmClose(true);
      return;
    }
    setDraft(undefined);
  }

  function beginEdit(target: string) {
    if (target === "shared") {
      select("shared");
      setDraft({
        hosts: [...(cfg.sharedHosts || [])],
        enabled: true,
        upstream: "",
        authHost: "",
        authType: "",
      });
    } else {
      select(target);
      setDraft({ ...cfg.registries[target], hosts: [...(cfg.registries[target]?.hosts || [])] });
    }
    setDirty(false);
  }

  const columnsOrderChanged = sorting.length > 0;

  return (
    <section className="card catalog-card" aria-labelledby={compact ? "overview-reg-title" : "registries-title"}>
      <div className="card-head catalog-head">
        <div>
          <div className="head-title-row">
            <h2 id={compact ? "overview-reg-title" : "registries-title"}>{compact ? "镜像仓库概览" : "已配置仓库"}</h2>
            <span className="count-pill mono">{enabledCount} / {all.length} 启用</span>
          </div>
          <p className="muted-text">{compact ? "默认使用共享入口拉取 Docker Hub，其余仓库可通过前缀或独立域名访问。" : "拖动左侧手柄可调整本地显示顺序；点击仓库配置上游与独立域名。"}</p>
        </div>
        {compact ? (
          <button type="button" className="btn btn-secondary btn-sm" onClick={open}>
            管理全部 <ChevronRight size={14} />
          </button>
        ) : (
          <div className="toolbar-actions">
            <div className="search-field">
              <Search size={14} />
              <input
                type="search"
                value={filter}
                onChange={(e) => search(e.target.value)}
                placeholder="搜索仓库或上游…"
                aria-label="搜索仓库"
              />
            </div>
            {sorting.length > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSorting([])}>
                <SlidersHorizontal size={13} /> 清除排序
              </button>
            )}
          </div>
        )}
      </div>

      {!compact && (
        <div className="shared-entry-bar">
          <div className="shared-entry-info">
            <span className="shared-icon"><SlidersHorizontal size={16} /></span>
            <div>
              <strong>共享业务入口</strong>
              <p className="mono">{cfg.sharedHosts?.length ? cfg.sharedHosts.join("  ·  ") : "尚未配置共享域名"}</p>
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => beginEdit("shared")}>
            编辑入口
          </button>
        </div>
      )}

      <div className="table-scroll registry-table-scroll" tabIndex={0} role="region" aria-label="镜像仓库列表">
        <table className="data-table registry-table">
          <caption className="visually-hidden">镜像仓库列表，点击任意行查看和编辑配置</caption>
          <thead>
            <tr>
              <th scope="col">
                <button type="button" className="th-sort-btn" aria-description="可排序" onClick={() => {
                  if (sorting[0]?.id === "name") setSorting(sorting[0].desc ? [] : [{ id: "name", desc: true }]);
                  else setSorting([{ id: "name", desc: false }]);
                }}>
                  仓库 <ArrowUpDown size={12} />
                </button>
              </th>
              <th scope="col">上游地址</th>
              <th scope="col">业务域名</th>
              <th scope="col">状态</th>
              <th scope="col" className="chevron-col"><span className="visually-hidden">操作</span></th>
            </tr>
          </thead>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={({ active, over }) => {
              if (!over || filter || columnsOrderChanged || String(active.id) === String(over.id)) return;
              const current = ids;
              const next = arrayMove(current, current.indexOf(String(active.id)), current.indexOf(String(over.id)));
              reorder(next);
              localStorage.setItem("order", next.join(","));
            }}
          >
            <SortableContext items={rows} strategy={verticalListSortingStrategy}>
              <tbody>
                {rows.map((k) => (
                  <SortableRow
                    key={k}
                    id={k}
                    compact={compact || !!filter || columnsOrderChanged}
                    enabled={cfg.modules.registry}
                    reg={cfg.registries[k]}
                    selected={id === k && !!draft}
                    onSelect={() => {
                      if (compact) {
                        open();
                      } else {
                        beginEdit(k);
                      }
                    }}
                  />
                ))}
              </tbody>
            </SortableContext>
          </DndContext>
        </table>
        {!rows.length && <div className="empty-table">没有匹配的仓库。</div>}
      </div>

      <Modal
        open={!!draft}
        onClose={closeEditor}
        title={shared ? "编辑共享入口" : `配置 ${names[id] || id}`}
        description={shared ? "所有共享域名都可代理任意启用的仓库，域名间用逗号分隔。" : `${id} · 修改保存后立即热加载到运行实例`}
        wide
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={closeEditor}>取消</button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={locked || !draft || !editorDirty}
              onClick={() => {
                if (!draft) return;
                const values = hosts.map((x) => x.trim()).filter(Boolean);
                save(
                  shared
                    ? { sharedHosts: values }
                    : { registries: { [id]: { ...draft, hosts: values } } },
                );
                setDirty(false);
                setDraft(undefined);
              }}
            >
              保存并应用
            </button>
          </>
        }
      >
        {draft && (
          <div className="editor-layout">
            <div className="editor-form">
              <fieldset disabled={locked} className="bare-fieldset">
                <legend className="visually-hidden">仓库参数</legend>
                {!shared && (
                  <>
                    <div className="editor-brand-banner">
                      <RegistryBrand id={id} />
                      <span className="mono muted-text">{id}</span>
                    </div>
                    <div className="switch-row compact-switch-row">
                      <div>
                        <strong>启用此仓库</strong>
                        <small>关闭后其独立域名与共享路径都将停止代理</small>
                      </div>
                      <label className="switch">
                        <input
                          type="checkbox"
                          role="switch"
                          checked={draft.enabled}
                          onChange={(e) => { setDraft({ ...draft, enabled: e.target.checked }); setDirty(true); }}
                        />
                        <span className="switch-track" aria-hidden="true" />
                        <span className="visually-hidden">启用此仓库</span>
                      </label>
                    </div>
                    <div className="field">
                      <label htmlFor="reg-upstream">上游地址</label>
                      <input id="reg-upstream" className="mono" value={draft.upstream} spellCheck={false} onChange={(e) => { setDraft({ ...draft, upstream: e.target.value }); setDirty(true); }} />
                      <small className="field-hint">不含 https:// 的 registry 主机名，例如 registry-1.docker.io</small>
                    </div>
                    <div className="field-grid-2">
                      <div className="field">
                        <label htmlFor="reg-auth-host">认证地址（可选）</label>
                        <input id="reg-auth-host" className="mono" value={draft.authHost || ""} spellCheck={false} onChange={(e) => { setDraft({ ...draft, authHost: e.target.value }); setDirty(true); }} />
                      </div>
                      <div className="field">
                        <label htmlFor="reg-auth-type">认证方式</label>
                        <input id="reg-auth-type" className="mono" value={draft.authType || ""} spellCheck={false} onChange={(e) => { setDraft({ ...draft, authType: e.target.value }); setDirty(true); }} />
                      </div>
                    </div>
                  </>
                )}
                <div className="field">
                  <label htmlFor="reg-hosts">{shared ? "共享域名" : "独立业务域名"}</label>
                  <input
                    id="reg-hosts"
                    className="mono"
                    value={hosts.join(", ")}
                    placeholder="例如 reg-ghcr.example.com"
                    spellCheck={false}
                    onChange={(e) => { setDraft({ ...draft, hosts: e.target.value.split(",") }); setDirty(true); }}
                  />
                  <small className="field-hint">多个域名用逗号分隔。仅填写域名本身，不含协议和端口；每个域名只能分配给一个入口。</small>
                </div>
              </fieldset>
            </div>
            {!shared && (
              <div className="editor-guide-side">
                {cfg.modules.registry && cfg.registries[id]?.enabled ? (
                  <ClientGuide
                    key={id}
                    id={id}
                    shared={cfg.sharedHosts || []}
                    dedicated={cfg.registries[id]?.hosts || []}
                  />
                ) : (
                  <div className="callout callout-info">
                    <p>启用「镜像代理」模块并启用此仓库后，可在这里生成对应的客户端配置。</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={confirmClose}
        onClose={() => setConfirmClose(false)}
        title="放弃未保存的修改？"
        description="当前编辑内容尚未应用到服务。"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirmClose(false)}>继续编辑</button>
            <button type="button" className="btn btn-danger" onClick={() => { setConfirmClose(false); setDirty(false); setDraft(undefined); }}>放弃修改</button>
          </>
        }
      >
        <p className="muted-text">关闭后本次输入将被丢弃，恢复到当前运行中的配置。</p>
      </Modal>
      {staleNotice && <p className="muted-text small-text pad-note">磁盘配置有未同步变更，编辑已暂时锁定。</p>}
    </section>
  );
}
