<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { AlertCircle, Box, Check, ChevronLeft, ChevronRight, Copy, Terminal } from 'lucide-vue-next'
import EmblaCarousel, { type EmblaCarouselType } from 'embla-carousel'
import { siGithub, siDocker, siKubernetes } from 'simple-icons'
import google from '../../admin/google-cloud.svg'
import microsoft from '../../admin/microsoft-icon.svg'
import quay from '../../admin/quay.svg'
import { modules } from '@/modules'
import { catalogs, guide, sample } from '../../shared/clients'
import { copyText } from '@/lib/utils'
import Input from '@/components/ui/Input.vue'

const icons: Record<string, typeof siGithub> = {
  'docker.io': siDocker,
  'ghcr.io': siGithub,
  'registry.k8s.io': siKubernetes,
}
const logos: Record<string, string> = {
  'quay.io': quay,
  'gcr.io': google,
  'mcr.microsoft.com': microsoft,
}
const names: Record<string, string> = Object.fromEntries(
  Object.entries(catalogs).map(([k, v]) => [k, v[0]]),
)

const ids = computed(() =>
  [...new Set([...Object.keys(catalogs), ...Object.keys(modules.registries)])].filter(
    (k) => modules.registries[k],
  ),
)
const id = ref('')
const name = ref('')
const index = ref(0)
const copied = ref('')
const failed = ref('')
const viewport = ref<HTMLElement | null>(null)
let embla: EmblaCarouselType | undefined
const canPrev = ref(false)
const canNext = ref(false)

onMounted(() => {
  if (!viewport.value) return
  embla = EmblaCarousel(viewport.value, { align: 'start', containScroll: 'trimSnaps', dragFree: true })
  const update = () => {
    canPrev.value = embla?.canScrollPrev() ?? false
    canNext.value = embla?.canScrollNext() ?? false
  }
  embla.on('select', update)
  embla.on('reInit', update)
  update()
})

onBeforeUnmount(() => embla?.destroy())

const url = new URL(window.location.origin)
function select(k: string) {
  id.value = k
  name.value = sample(k)
}
watch(
  ids,
  (items) => {
    if (!items.includes(id.value)) select(items[0] ?? '')
  },
  { immediate: true },
)
const config = computed(() => guide(id.value, modules.target === 'auto', url, name.value))
const tool = computed(() => config.value.tools[index.value] ?? config.value.tools[0]!)
watch([id, name, index], () => {
  copied.value = ''
  failed.value = ''
})
async function copy(code: string) {
  if (await copyText(code)) {
    copied.value = code
    setTimeout(() => {
      if (copied.value === code) copied.value = ''
    }, 1800)
  } else failed.value = code
}
</script>

<template>
  <section v-if="id" class="workbench" aria-labelledby="registry-guide-title">
    <div class="section-heading">
      <div class="section-title-group">
        <span class="section-index">02 / Registry Client</span>
        <h2 id="registry-guide-title">仓库客户端配置</h2>
        <p>
          选择上游仓库与运行工具，生成可直接粘贴的配置
          <span class="mono ml-1 text-xs text-muted-foreground">({{ modules.target === 'auto' ? '共享入口' : '独立入口' }} · {{ url.host }})</span>
        </p>
      </div>
      <div v-if="ids.length > 3" class="flex items-center gap-1.5">
        <button type="button" class="icon-button border border-[var(--line)]" :disabled="!canPrev" aria-label="向左滚动仓库" @click="embla?.scrollPrev()">
          <ChevronLeft class="size-4" />
        </button>
        <button type="button" class="icon-button border border-[var(--line)]" :disabled="!canNext" aria-label="向右滚动仓库" @click="embla?.scrollNext()">
          <ChevronRight class="size-4" />
        </button>
      </div>
    </div>

    <div class="surface-card">
      <div ref="viewport" class="overflow-hidden pt-4">
        <div class="flex gap-2.5 px-4 pb-4">
          <button
            v-for="key in ids"
            :key="key"
            type="button"
            :aria-pressed="id === key"
            class="registry-tile min-w-[178px] flex-1"
            @click="select(key)"
          >
            <span class="registry-logo">
              <svg v-if="icons[key]" viewBox="0 0 24 24" aria-hidden="true">
                <path :fill="'#' + icons[key]!.hex" :d="icons[key]!.path" />
              </svg>
              <img v-else-if="logos[key]" :src="logos[key]" alt="" />
              <Box v-else class="size-5 text-muted-foreground" />
            </span>
            <span class="registry-tile-text">
              <strong>{{ names[key] || key }}</strong>
              <small>{{ key }}</small>
            </span>
          </button>
        </div>
      </div>

      <div class="guide-body border-t border-[var(--line)]">
        <div class="guide-fields">
          <label class="field">
            <span class="field-label">镜像路径</span>
            <Input v-model="name" :placeholder="sample(id)" aria-label="镜像路径" />
          </label>
          <div class="field">
            <span class="field-label">拉取地址预览</span>
            <div class="flex h-11 items-center overflow-x-auto rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3.5 font-mono text-xs whitespace-nowrap text-[var(--ink-soft)]">
              <Terminal class="mr-2 size-3.5 shrink-0 opacity-60" />
              {{ config.image }}
            </div>
          </div>
        </div>

        <div class="segmented" role="group" aria-label="客户端工具">
          <button
            v-for="(item, i) in config.tools"
            :key="item.label"
            type="button"
            :aria-pressed="index === i"
            @click="index = i"
          >
            {{ item.label }}
          </button>
        </div>

        <p v-if="!config.valid" role="alert" class="field-error">
          <AlertCircle class="size-4" />
          请输入仓库内的有效镜像路径，例如 {{ sample(id) }}。
        </p>
        <template v-else>
          <p class="guide-note">{{ tool.note }}</p>
          <p v-if="!config.tls" class="notice-note">
            <AlertCircle class="mt-0.5 size-4 shrink-0" />
            <span>当前为 HTTP。远程客户端通常要求 HTTPS，请通过有可信证书的域名访问后复制。</span>
          </p>
          <p v-if="['127.0.0.1', 'localhost'].includes(url.hostname)" class="notice-note">
            <AlertCircle class="mt-0.5 size-4 shrink-0" />
            <span>此地址仅适用于代理所在主机。其他节点请使用可达的业务域名。</span>
          </p>

          <div v-for="block in tool.blocks" :key="block.title" class="code-card">
            <div class="code-card-head">
              <span>{{ block.title }}</span>
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-[#dce8df] transition-colors hover:bg-white/10"
                @click="copy(block.code)"
              >
                <Check v-if="copied === block.code" class="size-3.5 text-[#7ac29b]" />
                <Copy v-else class="size-3.5" />
                {{ copied === block.code ? '已复制' : '复制' }}
              </button>
            </div>
            <pre tabindex="0"><code>{{ block.code }}</code></pre>
          </div>
          <p v-if="failed" class="field-error">浏览器未授权剪贴板，请选中代码手动复制。</p>
          <p v-if="tool.after" class="guide-note text-xs !text-muted-foreground">{{ tool.after }}</p>
        </template>
      </div>
    </div>
  </section>
</template>
