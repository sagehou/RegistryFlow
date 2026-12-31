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
  <div class="narrow-page">
    <h1 class="page-title-clean">离线下载</h1>

    <div class="simple-segmented" role="group" aria-label="下载模式">
      <button type="button" :aria-pressed="mode === 'single'" @click="mode = 'single'">单个镜像</button>
      <button type="button" :aria-pressed="mode === 'batch'" @click="mode = 'batch'">批量</button>
    </div>

    <form class="clean-form" @submit.prevent="submit">
      <label v-if="mode === 'single'" class="clean-field">
        <span class="clean-label">镜像</span>
        <Input v-model="singleImage" placeholder="nginx:latest" class="font-mono" />
      </label>

      <label v-else class="clean-field">
        <span class="clean-label">镜像列表</span>
        <div class="drop-textarea" :data-dragging="dragging" @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="onDrop">
          <Textarea v-model="batchText" placeholder="nginx:latest&#10;redis:7-alpine&#10;# 支持拖入 .txt 清单" />
          <span v-if="batchCount" class="drop-count">{{ batchCount }}</span>
        </div>
      </label>

      <div class="clean-field">
        <span class="clean-label">架构</span>
        <div class="simple-segmented full" role="radiogroup" aria-label="目标架构">
          <label v-for="p in platforms" :key="p.value || 'default'" class="seg-radio" :data-checked="platform === p.value">
            <input v-model="platform" type="radio" :value="p.value" class="visually-hidden">
            <span>{{ p.label }}</span>
          </label>
        </div>
      </div>

      <div class="switch-line">
        <span>保留压缩层</span>
        <Switch v-model:checked="compressed" label="保留压缩层" />
      </div>

      <p v-if="error" role="alert" class="inline-error">
        <AlertCircle class="size-3.5 shrink-0" /> {{ error }}
      </p>

      <div class="form-actions">
        <Button type="submit" :disabled="busy">
          <Loader2 v-if="busy" class="size-4 animate-spin" />
          {{ busy ? '准备中' : '下载' }}
        </Button>
      </div>
    </form>
  </div>
</template>
