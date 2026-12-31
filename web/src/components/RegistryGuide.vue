<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { AlertCircle, Box, Check, ChevronLeft, ChevronRight, Copy } from 'lucide-vue-next'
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
const names: Record<string, string> = Object.fromEntries(Object.entries(catalogs).map(([k, v]) => [k, v[0]]))

const ids = computed(() => [...new Set([...Object.keys(catalogs), ...Object.keys(modules.registries)])].filter((k) => modules.registries[k]))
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
function select(k: string) { id.value = k; name.value = sample(k) }
watch(ids, (items) => { if (!items.includes(id.value)) select(items[0] ?? '') }, { immediate: true })

const config = computed(() => guide(id.value, modules.target === 'auto', url, name.value))
const tool = computed(() => config.value.tools[index.value] ?? config.value.tools[0]!)
watch([id, name, index], () => { copied.value = '' })

async function copy(code: string) {
  if (await copyText(code)) {
    copied.value = code
    setTimeout(() => { if (copied.value === code) copied.value = '' }, 1600)
  }
}
</script>

<template>
  <section v-if="id" class="registry-section" aria-labelledby="reg-title">
    <div class="surface-card">
      <div class="card-header">
        <h2 id="reg-title">镜像拉取与客户端配置</h2>
        <div v-if="ids.length > 4" class="flex gap-1">
          <button type="button" class="icon-button bordered" :disabled="!canPrev" aria-label="上一组仓库" @click="embla?.scrollPrev()"><ChevronLeft class="size-3.5" /></button>
          <button type="button" class="icon-button bordered" :disabled="!canNext" aria-label="下一组仓库" @click="embla?.scrollNext()"><ChevronRight class="size-3.5" /></button>
        </div>
      </div>

      <div class="registry-brands-strip">
        <div ref="viewport" class="brands-viewport">
          <div class="brands-track">
            <button v-for="key in ids" :key="key" type="button" class="brand-tile" :class="{ active: id === key }" :aria-pressed="id === key" @click="select(key)">
              <span class="logo-wrap">
                <svg v-if="icons[key]" viewBox="0 0 24 24" aria-hidden="true"><path :fill="'#' + icons[key]!.hex" :d="icons[key]!.path" /></svg>
                <img v-else-if="logos[key]" :src="logos[key]" alt="">
                <Box v-else class="size-4 text-muted-foreground" />
              </span>
              <span>{{ names[key] || key }}</span>
            </button>
          </div>
        </div>
      </div>

      <div class="registry-fields">
        <label>
          <span class="clean-label">镜像名称</span>
          <input v-model="name" class="field-box" type="text" spellcheck="false" autocapitalize="off" :placeholder="sample(id)">
        </label>
        <div>
          <span class="clean-label">拉取地址</span>
          <div class="field-box field-preview">{{ config.image }}</div>
        </div>
      </div>

      <div class="tool-pills" role="group" aria-label="客户端工具">
        <button v-for="(item, i) in config.tools" :key="item.label" type="button" :class="{ active: index === i }" :aria-pressed="index === i" @click="index = i">{{ item.label }}</button>
      </div>

      <div class="code-list">
        <p v-if="!config.valid" role="alert" class="inline-error"><AlertCircle class="size-3.5" /> 镜像路径无效，例如 {{ sample(id) }}</p>
        <template v-else>
          <div v-for="block in tool.blocks" :key="block.title" class="code-block">
            <div class="code-block-head">
              <span class="truncate pr-3">{{ block.title }}</span>
              <button type="button" class="code-copy-btn" @click="copy(block.code)">
                <Check v-if="copied === block.code" class="size-3 text-[#80c29f]" />
                <Copy v-else class="size-3" />
                {{ copied === block.code ? '已复制' : '复制' }}
              </button>
            </div>
            <pre tabindex="0"><code>{{ block.code }}</code></pre>
          </div>
          <p v-if="tool.after" class="inline-note">{{ tool.after }}</p>
          <p v-if="!config.tls" class="inline-note">当前为 HTTP 连接，远程客户端通常要求配置 HTTPS。</p>
        </template>
      </div>
    </div>
  </section>
</template>
