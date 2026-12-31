import google from "./google-cloud.svg";
import quay from "./quay.svg";
import microsoft from "./microsoft-icon.svg";
import { useMemo, useState } from "react";
import { getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from "@tanstack/react-table";
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowUpDown, ChevronRight, Globe, GripVertical, Search } from "lucide-react";
import { siGithub, siDocker, siKubernetes } from "simple-icons";
import { ClientGuide } from "./ClientGuide";
import { Modal } from "./Modal";
import type { Config, Registry } from "./api";

const names: Record<string, string> = {
  "docker.io": "Docker Hub", "ghcr.io": "GHCR", "quay.io": "Quay",
  "mcr.microsoft.com": "Microsoft", "registry.k8s.io": "Kubernetes", "gcr.io": "Google Cloud",
};

function Logo({ id }: { id: string }) {
  const icon = { "docker.io": siDocker, "ghcr.io": siGithub, "registry.k8s.io": siKubernetes }[id];
  const image = { "mcr.microsoft.com": microsoft, "quay.io": quay, "gcr.io": google }[id];
  return (
    <span className="reg-logo">
      {icon ? <svg viewBox="0 0 24 24" aria-hidden="true"><path fill={"#" + icon.hex} d={icon.path} /></svg> : image ? <img alt="" src={image} /> : null}
    </span>
  );
}

function SortableRow({ id, reg, compact, enabled, onOpen }: { id: string; reg: Registry; compact: boolean; enabled: boolean; onOpen: () => void }) {
  const { setNodeRef, transform, transition, attributes, listeners, isDragging } = useSortable({ id, disabled: compact });
  const active = reg.enabled && enabled;
  return (
    <tr ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.55 : 1 }} onClick={onOpen}>
      <td>
        <div className="flex items-center gap-2">
          {!compact && (
            <button type="button" {...attributes} {...listeners} className="drag-handle" onClick={(e) => e.stopPropagation()} aria-label={`调整 ${names[id] || id} 顺序`}>
              <GripVertical size={14} />
            </button>
          )}
          <div className="reg-cell">
            <Logo id={id} />
            <div>
              <div className="reg-title">{names[id] || id}</div>
              <div className="reg-sub">{id}</div>
            </div>
          </div>
        </div>
      </td>
      <td className="font-mono muted text-xs upstream-col">{reg.upstream}</td>
      <td className="font-mono muted text-xs hosts-col">{reg.hosts?.length ? reg.hosts.join(", ") : "—"}</td>
      <td className="status-col"><span className={`pill ${active ? "on" : ""}`}><span className="dot" />{active ? "运行中" : "已停用"}</span></td>
      <td className="muted chevron-col"><ChevronRight size={14} className="inline" /></td>
    </tr>
  );
}

export function Registries({ cfg, compact, save, locked, open }: { cfg: Config; compact: boolean; save: (patch: Partial<Config>) => void; locked: boolean; open: () => void }) {
  const [order, reorder] = useState<string[]>(() => localStorage.getItem("order")?.split(",").filter(Boolean) || []);
  const [selected, select] = useState("");
  const [filter, search] = useState("");
  const [draft, setDraft] = useState<Registry>();
  const [dirty, setDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([]);
  const all = Object.keys(cfg.registries || {});

  const ids = useMemo(() =>
    [...new Set([...order.filter((k) => all.includes(k)), ...all])].filter((k) => `${k} ${names[k] || ""} ${cfg.registries[k].upstream}`.toLowerCase().includes(filter.toLowerCase())),
    [order, all.join("|"), filter, cfg.registries],
  );

  const columns = useMemo<ColumnDef<{ key: string }>[]>(() => [{ accessorFn: (row) => names[row.key] || row.key, id: "name" }], []);
  const table = useReactTable({
    data: useMemo(() => ids.map((key) => ({ key })), [ids]),
    state: { sorting }, onSortingChange: setSorting, columns,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
  });
  const rows = table.getRowModel().rows.map(({ original }) => original.key);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const shared = selected === "shared";
  const hosts = draft?.hosts || [];
  const columnsSorted = sorting.length > 0;

  function closeEditor() { if (dirty) setConfirmClose(true); else setDraft(undefined); }

  function beginEdit(target: string) {
    select(target);
    setDraft(target === "shared"
      ? { hosts: [...(cfg.sharedHosts || [])], enabled: true, upstream: "", authHost: "", authType: "" }
      : { ...cfg.registries[target], hosts: [...(cfg.registries[target]?.hosts || [])] });
    setDirty(false);
  }

  return (
    <section className="card" aria-label={compact ? "仓库" : undefined}>
      <div className="card-head">
        <div className="flex items-center gap-2">
          <h2>{compact ? "镜像仓库" : "已配置仓库"}</h2>
          <span className="pill">{all.filter((k) => cfg.registries[k].enabled && cfg.modules.registry).length} / {all.length}</span>
        </div>
        {compact ? (
          <button type="button" className="btn btn-secondary btn-sm" onClick={open}>管理</button>
        ) : (
          <div className="flex items-center gap-2">
            <div className="search-box">
              <Search size={13} />
              <input type="search" value={filter} onChange={(e) => search(e.target.value)} placeholder="搜索仓库…" aria-label="搜索仓库" />
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => beginEdit("shared")}><Globe size={12} /> 共享入口</button>
          </div>
        )}
      </div>

      <div className={`table-scroll ${compact ? "compact-table-scroll" : ""}`} tabIndex={0} role="region" aria-label="镜像仓库列表">
        <table className="clean-table">
          <thead>
            <tr>
              <th scope="col">
                <button type="button" className="th-sort" onClick={() => setSorting(sorting[0]?.id === "name" ? (sorting[0].desc ? [] : [{ id: "name", desc: true }]) : [{ id: "name", desc: false }])}>
                  仓库 <ArrowUpDown size={11} />
                </button>
              </th>
              <th scope="col" className="upstream-col">上游</th>
              <th scope="col" className="hosts-col">业务域名</th>
              <th scope="col" className="status-col">状态</th>
              <th scope="col"><span className="visually-hidden">操作</span></th>
            </tr>
          </thead>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
            if (!over || filter || columnsSorted || String(active.id) === String(over.id)) return;
            const next = arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
            reorder(next); localStorage.setItem("order", next.join(","));
          }}>
            <SortableContext items={rows} strategy={verticalListSortingStrategy}>
              <tbody>
                {rows.map((k) => (
                  <SortableRow key={k} id={k} reg={cfg.registries[k]} compact={compact || !!filter || columnsSorted} enabled={cfg.modules.registry} onOpen={() => compact ? open() : beginEdit(k)} />
                ))}
              </tbody>
            </SortableContext>
          </DndContext>
        </table>
      </div>

      <Modal
        open={!!draft}
        onClose={closeEditor}
        title={shared ? "共享入口" : (names[selected] || selected)}
        wide={!shared}
        footer={<>
          <button type="button" className="btn btn-secondary" onClick={closeEditor}>取消</button>
          <button type="button" className="btn btn-primary" disabled={locked || !draft || !dirty} onClick={() => {
            if (!draft) return;
            const values = hosts.map((x) => x.trim()).filter(Boolean);
            save(shared ? { sharedHosts: values } : { registries: { [selected]: { ...draft, hosts: values } } });
            setDirty(false); setDraft(undefined);
          }}>保存并应用</button>
        </>}
      >
        {draft && (
          <div className={shared ? "" : "editor-cols"}>
            <fieldset disabled={locked} className="bare-fieldset stack m-0">
              <legend className="visually-hidden">仓库设置</legend>
              {!shared && (
                <>
                  <label className="switch-line">
                    <span>启用此仓库</span>
                    <span className="switch">
                      <input type="checkbox" role="switch" checked={draft.enabled} onChange={(e) => { setDraft({ ...draft, enabled: e.target.checked }); setDirty(true); }} />
                      <span className="switch-track" aria-hidden="true" />
                    </span>
                  </label>
                  <div className="field">
                    <label htmlFor="reg-upstream">上游地址</label>
                    <input id="reg-upstream" className="mono" value={draft.upstream} spellCheck={false} onChange={(e) => { setDraft({ ...draft, upstream: e.target.value }); setDirty(true); }} />
                  </div>
                  <div className="grid-2">
                    <div className="field">
                      <label htmlFor="reg-auth-host">认证地址</label>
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
                <label htmlFor="reg-hosts">业务域名</label>
                <input id="reg-hosts" className="mono" value={hosts.join(", ")} placeholder="多个域名用逗号分隔，不含协议和端口" spellCheck={false} onChange={(e) => { setDraft({ ...draft, hosts: e.target.value.split(",") }); setDirty(true); }} />
              </div>
            </fieldset>
            {!shared && (
              <div>
                {cfg.modules.registry && cfg.registries[selected]?.enabled ? (
                  <ClientGuide key={selected} id={selected} shared={cfg.sharedHosts || []} dedicated={cfg.registries[selected]?.hosts || []} />
                ) : null}
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={confirmClose} onClose={() => setConfirmClose(false)} title="放弃未保存的修改？"
        footer={<>
          <button type="button" className="btn btn-secondary" onClick={() => setConfirmClose(false)}>继续编辑</button>
          <button type="button" className="btn btn-danger" onClick={() => { setConfirmClose(false); setDirty(false); setDraft(undefined); }}>放弃修改</button>
        </>}>
        <p className="text-sm muted m-0">本次输入的更改尚未应用。</p>
      </Modal>
    </section>
  );
}
