<script setup lang="ts">
import { computed, ref } from 'vue'
import { AlertCircle, Loader2 } from 'lucide-vue-next'
import {
  fetchImageInfo,
  prepareBatchDownload,
  prepareSingleDownload,
  triggerDownload,
} from '@/api'
import { errorMessage } from '@/lib/utils'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Textarea from '@/components/ui/Textarea.vue'
import Switch from '@/components/ui/Switch.vue'

const mode = ref<'single' | 'batch'>('single')
const singleImage = ref('')
const platform = ref('linux/amd64')
const compressed = ref(true)
const batchText = ref('')
const busy = ref(false)
const dragging = ref(false)
const error = ref('')

const platforms = [
  { value: 'linux/amd64', label: 'linux/amd64' },
  { value: 'linux/arm64', label: 'linux/arm64' },
  { value: '', label: '默认' },
]

const batchCount = computed(() =>
  new Set(batchText.value.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))).size,
)

async function submit() {
  error.value = ''
  const images = mode.value === 'single'
    ? [singleImage.value.trim()].filter(Boolean)
    : [...new Set(batchText.value.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')))]
  if (!images.length) {
    error.value = '请输入镜像名称'
    return
  }

  busy.value = true
  try {
    for (const img of images) await fetchImageInfo(img)
    const data = mode.value === 'single'
      ? await prepareSingleDownload({ image: images[0]!, platform: platform.value, compressed: compressed.value })
      : await prepareBatchDownload({ images, platform: platform.value, useCompressedLayers: compressed.value })
    if (!data.download_url) throw new Error('下载地址生成失败')
    triggerDownload(data.download_url)
  } catch (e) {
    error.value = errorMessage(e, '下载准备失败')
  } finally {
    busy.value = false
  }
}

function onDrop(e: DragEvent) {
  dragging.value = false
  const file = e.dataTransfer?.files?.[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => { batchText.value = String(reader.result || '') }
  reader.readAsText(file)
}
</script>

<template>
  <div class="page-narrow">
    <h1 class="page-heading">离线下载</h1>

    <div class="segmented-tabs" role="group" aria-label="下载模式">
      <button type="button" :aria-pressed="mode === 'single'" @click="mode = 'single'">单个镜像</button>
      <button type="button" :aria-pressed="mode === 'batch'" @click="mode = 'batch'">批量清单</button>
    </div>

    <form class="surface-card form-body" @submit.prevent="submit">
      <div v-if="mode === 'single'" class="form-field">
        <label for="offline-single">镜像名称</label>
        <input id="offline-single" v-model="singleImage" class="field-box" placeholder="nginx:latest 或 ghcr.io/org/app:v1" spellcheck="false">
      </div>

      <div v-else class="form-field">
        <label for="offline-batch">镜像列表</label>
        <div class="drop-list" :class="{ dragging }" @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="onDrop">
          <textarea id="offline-batch" v-model="batchText" placeholder="nginx:latest&#10;redis:7-alpine&#10;# 每行一个镜像，支持拖入 .txt 清单"></textarea>
          <span v-if="batchCount" class="drop-meta">{{ batchCount }} 个</span>
        </div>
      </div>

      <fieldset class="form-field border-0 p-0 m-0">
        <legend class="form-legend mb-1 p-0">目标架构</legend>
        <div class="radio-cards">
          <label v-for="p in platforms" :key="p.value || 'default'" class="radio-card">
            <input v-model="platform" type="radio" name="platform" :value="p.value">
            <span>{{ p.label }}</span>
          </label>
        </div>
      </fieldset>

      <div class="switch-row">
        <span>保留压缩层</span>
        <Switch v-model:checked="compressed" label="保留压缩层" />
      </div>

      <p v-if="error" role="alert" class="inline-error !mt-0"><AlertCircle class="size-3.5 shrink-0" /> {{ error }}</p>

      <div class="form-footer">
        <button type="submit" class="btn btn-primary btn-lg" :disabled="busy">
          <Loader2 v-if="busy" class="size-4 animate-spin" />
          {{ busy ? '正在准备…' : '打包并下载' }}
        </button>
      </div>
    </form>
  </div>
</template>
