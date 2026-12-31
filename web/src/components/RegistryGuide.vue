<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { AlertCircle, Check, ChevronLeft, ChevronRight, Copy } from 'lucide-vue-next'
import EmblaCarousel, { type EmblaCarouselType } from 'embla-carousel'
import { siGithub, siDocker, siKubernetes } from 'simple-icons'
import google from '../../admin/google-cloud.svg'
import microsoft from '../../admin/microsoft-icon.svg'
import quay from '../../admin/quay.svg'
import { modules } from '@/modules'
import { catalogs, guide, sample } from '../../shared/clients'
import { copyText } from '@/lib/utils'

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

const viewport = ref<HTMLElement | null>(null)
let embla: EmblaCarouselType | undefined
const canPrev = ref(false)
const canNext = ref(false)

onMounted(() => {
  if (!viewport.value) return
  embla = EmblaCarousel(viewport.value, { align: 'start', containScroll: 'trimSnaps' })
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

async function copy(code: string) {
  if (await copyText(code)) {
    copied.value = code
    setTimeout(() => {
      if (copied.value === code) copied.value = ''
    }, 1600)
  }
}
</script>

<template>
  <section v-if="id" class="pt-6">
    <div class="flex items-center gap-1 border-b pb-3" style="border-color: var(--line)">
      <div ref="viewport" class="min-w-0 flex-1 overflow-hidden">
        <div class="flex gap-1.5">
          <button
            v-for="key in ids"
            :key="key"
            type="button"
            class="brand-tab shrink-0"
            :class="{ active: id === key }"
            :aria-pressed="id === key"
            @click="select(key)"
          >
            <svg v-if="icons[key]" viewBox="0 0 24 24" aria-hidden="true">
              <path :fill="'#' + icons[key]!.hex" :d="icons[key]!.path" />
            </svg>
            <img v-else-if="logos[key]" :src="logos[key]" alt="">
            <span>{{ names[key] || key }}</span>
          </button>
        </div>
      </div>
      <template v-if="canPrev || canNext">
        <button type="button" class="icon-button" :disabled="!canPrev" aria-label="向左滚动" @click="embla?.scrollPrev()"><ChevronLeft class="size-4" /></button>
        <button type="button" class="icon-button" :disabled="!canNext" aria-label="向右滚动" @click="embla?.scrollNext()"><ChevronRight class="size-4" /></button>
      </template>
    </div>

    <div class="pt-5">
      <input
        v-model="name"
        class="image-input"
        type="text"
        spellcheck="false"
        autocorrect="off"
        autocapitalize="off"
        aria-label="镜像路径"
        :placeholder="sample(id)"
      >

      <div class="tool-tabs" role="group" aria-label="客户端工具">
        <button
          v-for="(item, i) in config.tools"
          :key="item.label"
          type="button"
          :class="{ active: index === i }"
          :aria-pressed="index === i"
          @click="index = i"
        >
          {{ item.label }}
        </button>
      </div>

      <p v-if="!config.valid" role="alert" class="inline-error">
        <AlertCircle class="size-3.5" />
        镜像路径无效，例如 {{ sample(id) }}
      </p>
      <template v-else>
        <div v-for="block in tool.blocks" :key="block.title" class="code-block">
          <pre tabindex="0"><code>{{ block.code }}</code></pre>
          <button type="button" class="code-copy" :aria-label="copied === block.code ? '已复制' : '复制代码'" :title="copied === block.code ? '已复制' : '复制'" @click="copy(block.code)">
            <Check v-if="copied === block.code" class="size-3.5 text-[#7ac29b]" />
            <Copy v-else class="size-3.5" />
          </button>
        </div>
        <p v-if="!config.tls || ['127.0.0.1', 'localhost'].includes(url.hostname)" class="inline-warn">
          {{ !config.tls ? '当前为 HTTP，远程客户端通常要求 HTTPS。' : '当前地址为本机地址，其他节点请使用可达的业务域名访问。' }}
        </p>
      </template>
    </div>
  </section>
</template>
