<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Check, Copy, Box } from "lucide-vue-next";
import { siGithub, siDocker, siKubernetes } from "simple-icons";
import google from "../../admin/google-cloud.svg";
import microsoft from "../../admin/microsoft-icon.svg";
import quay from "../../admin/quay.svg";
import { modules } from "@/modules";
import { catalogs, guide, sample } from "../../shared/clients";
import { copyText } from "@/lib/utils";
const icons: Record<string, typeof siGithub> = {
  "docker.io": siDocker,
  "ghcr.io": siGithub,
  "registry.k8s.io": siKubernetes,
};
const logos: Record<string, string> = {
  "quay.io": quay,
  "gcr.io": google,
  "mcr.microsoft.com": microsoft,
};
const ids = computed(() =>
  [
    ...new Set([...Object.keys(catalogs), ...Object.keys(modules.registries)]),
  ].filter((k) => modules.registries[k]),
);
const id = ref(""),
  name = ref(""),
  index = ref(0),
  copied = ref(""),
  failed = ref("");
const url = new URL(window.location.origin);
function select(k: string) {
  id.value = k;
  name.value = sample(k);
}
watch(
  ids,
  (items) => {
    if (!items.includes(id.value)) select(items[0] ?? "");
  },
  { immediate: true },
);
const config = computed(() =>
  guide(id.value, modules.target === "auto", url, name.value),
);
const tool = computed(() => config.value.tools[index.value]!);
watch([id, name, index], () => {
  copied.value = "";
  failed.value = "";
});
async function copy(code: string) {
  if (await copyText(code)) {
    copied.value = code;
    setTimeout(() => {
      if (copied.value === code) copied.value = "";
    }, 1800);
  } else failed.value = code;
}
</script>
<template>
  <section v-if="id" class="guide">
    <div class="heading">
      <h2>镜像仓库</h2>
      <small
        >{{ modules.target === "auto" ? "共享入口" : "独立入口" }} ·
        {{ url.host }}</small
      >
    </div>
    <div class="choices">
      <button
        v-for="key in ids"
        :key="key"
        :aria-pressed="id === key"
        @click="select(key)"
      >
        <svg v-if="icons[key]" viewBox="0 0 24 24">
          <path :fill="'#' + icons[key]!.hex" :d="icons[key]!.path" />
        </svg>
        <img v-else-if="logos[key]" :src="logos[key]" alt="" /><Box v-else />
        {{ catalogs[key]?.[0] || key }}
      </button>
    </div>
    <label
      >镜像名称
      <input v-model="name" spellcheck="false" :placeholder="sample(id)"
    /></label>
    <div class="tabs">
      <button
        v-for="(item, i) in config.tools"
        :key="item.label"
        :aria-pressed="index === i"
        @click="index = i"
      >
        {{ item.label }}
      </button>
    </div>
    <p v-if="!config.valid" role="alert">
      请输入仓库内的镜像路径，例如 {{ sample(id) }}。
    </p>
    <template v-else>
      <p>{{ tool.note }}</p>
      <p v-if="!config.tls">
        当前为 HTTP。远程客户端通常要求
        HTTPS，请通过有可信证书的域名访问后复制。
      </p>
      <p v-if="['127.0.0.1', 'localhost'].includes(url.hostname)">
        此地址仅适用于代理所在主机。其他节点请使用可达的业务域名。
      </p>
      <div v-for="block in tool.blocks" :key="block.title" class="snippet">
        <div class="heading">
          <span>{{ block.title }}</span
          ><button @click="copy(block.code)">
            <Check v-if="copied === block.code" /><Copy v-else />{{
              copied === block.code ? "已复制" : "复制"
            }}
          </button>
        </div>
        <pre tabindex="0">{{ block.code }}</pre>
        <small v-if="failed === block.code"
          >浏览器未授权剪贴板，请选择上方内容手动复制。</small
        >
      </div>
      <p v-if="tool.after">{{ tool.after }}</p>
    </template>
  </section>
</template>
<style scoped>
.guide {
  padding-top: 36px;
  text-align: left;
  font-size: 14px;
}
.heading,
.choices,
.tabs,
button {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.heading {
  justify-content: space-between;
  overflow-wrap: anywhere;
}
h2 {
  font-size: 20px;
  font-weight: 650;
}
.choices {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(116px, 1fr));
  margin: 18px 0;
}
button {
  padding: 9px;
  cursor: pointer;
  border-radius: 9px;
  font-weight: 600;
  justify-content: center;
}
.choices button {
  border: 1px solid var(--border);
  flex-direction: column;
  min-height: 80px;
  overflow-wrap: anywhere;
}
button:hover,
button[aria-pressed="true"] {
  background: var(--muted);
}
.choices button[aria-pressed="true"] {
  border-color: currentColor;
}
img,
svg {
  width: 23px;
  height: 23px;
}
:global(.dark) .choices svg {
  background: white;
  border-radius: 6px;
  padding: 2px;
}
input {
  width: 100%;
  margin: 7px 0 18px;
  border: 1px solid var(--border);
  padding: 11px 13px;
  border-radius: 9px;
  font-family: monospace;
}
.tabs {
  gap: 4px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 10px;
}
.tabs button[aria-pressed="true"] {
  background: var(--foreground);
  color: var(--background);
}
p,
small {
  color: var(--muted-foreground);
  margin: 12px 0;
}
.snippet {
  border: 1px solid var(--border);
  border-radius: 12px;
  overflow: hidden;
  margin-top: 12px;
}
.snippet .heading {
  background: var(--muted);
  padding: 6px 14px;
  font-size: 13px;
}
.snippet svg {
  width: 15px;
  height: 15px;
}
pre {
  padding: 18px;
  overflow: auto;
  user-select: all;
}
</style>
