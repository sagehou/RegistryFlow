<script setup lang="ts">
import { computed, ref } from 'vue'
import { AlertCircle, CheckCircle2, Container, Download, Layers, Loader2, Package } from 'lucide-vue-next'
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
const singlePlatform = ref('linux/amd64')
const singleCompressed = ref(true)
const singleStatus = ref('')
const singleError = ref('')
const singleLoading = ref(false)

const batchText = ref('')
const batchPlatform = ref('linux/amd64')
const batchCompressed = ref(true)
const batchStatus = ref('')
const batchError = ref('')
const batchLoading = ref(false)
const dragging = ref(false)

const platforms = [
  { value: 'linux/amd64', label: 'linux/amd64' },
  { value: 'linux/arm64', label: 'linux/arm64' },
  { value: '', label: '默认架构' },
]

const batchImages = computed(() =>
  batchText.value
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#')),
)
const uniqueBatchCount = computed(() => new Set(batchImages.value).size)
const activePlatform = computed(() => mode.value === 'single' ? singlePlatform.value : batchPlatform.value)
const activeCompressed = computed(() => mode.value === 'single' ? singleCompressed.value : batchCompressed.value)

async function preflight(images: string[]) {
  for (const image of [...new Set(images)]) {
    await fetchImageInfo(image)
  }
}

async function onSingleSubmit() {
  singleError.value = ''
  singleStatus.value = ''
  const image = singleImage.value.trim()
  if (!image) {
    singleError.value = '请输入镜像名称，例如 nginx 或 user/app:tag'
    return
  }

  singleLoading.value = true
  singleStatus.value = '正在检查镜像并准备打包…'
  try {
    await preflight([image])
    const data = await prepareSingleDownload({
      image,
      platform: singlePlatform.value,
      compressed: singleCompressed.value,
    })
    if (!data.download_url) throw new Error('下载地址生成失败')
    triggerDownload(data.download_url)
    const platformText = singlePlatform.value.trim() ? ` (${singlePlatform.value.trim()})` : ''
    singleStatus.value = `已开始下载 ${image}${platformText}，完成后可执行 docker load`
  } catch (e) {
    singleStatus.value = ''
    singleError.value = errorMessage(e, '下载准备失败，请检查镜像名称与网络状态')
  } finally {
    singleLoading.value = false
  }
}

async function onBatchSubmit() {
  batchError.value = ''
  batchStatus.value = ''
  const images = [...new Set(batchImages.value)]
  if (!images.length) {
    batchError.value = '请输入至少一个镜像名称'
    return
  }

  batchLoading.value = true
  batchStatus.value = `正在检查 ${images.length} 个镜像并准备打包…`
  try {
    await preflight(images)
    const data = await prepareBatchDownload({
      images,
      platform: batchPlatform.value,
      useCompressedLayers: batchCompressed.value,
    })
    if (!data.download_url) throw new Error('下载地址生成失败')
    triggerDownload(data.download_url)
    batchStatus.value = `已开始下载包含 ${images.length} 个镜像的归档`
  } catch (e) {
    batchStatus.value = ''
    batchError.value = errorMessage(e, '批量下载准备失败')
  } finally {
    batchLoading.value = false
  }
}

function onDrop(e: DragEvent) {
  dragging.value = false
  const file = e.dataTransfer?.files?.[0]
  if (!file) return
  if (!file.name.endsWith('.txt') && !file.name.endsWith('.list') && !file.name.endsWith('.yaml')) {
    batchError.value = '请拖入 .txt 或 .list 镜像清单文件'
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    batchText.value = String(reader.result || '')
    batchError.value = ''
  }
  reader.readAsText(file)
}
</script>

<template>
  <div>
    <section class="offline-hero">
      <div>
        <span class="status-pill"><span class="status-dot" />Offline Image Archive</span>
        <h1>离线镜像下载</h1>
        <p>在联网机器打包为 tar 归档，拷贝到离线环境执行 docker load 即可导入。</p>
      </div>
      <div class="offline-meta">
        <div>FORMAT · TAR</div>
        <div>STREAM · DIRECT</div>
      </div>
    </section>

    <div class="download-workbench">
      <div class="download-mode-tabs" role="group" aria-label="下载模式">
        <button type="button" :aria-pressed="mode === 'single'" @click="mode = 'single'">
          <Package class="size-4" />
          单个镜像
        </button>
        <button type="button" :aria-pressed="mode === 'batch'" @click="mode = 'batch'">
          <Layers class="size-4" />
          批量清单
        </button>
      </div>

      <div class="surface-card download-panel">
        <form v-if="mode === 'single'" class="download-form" @submit.prevent="onSingleSubmit">
          <label class="field">
            <span class="field-label">镜像名称</span>
            <Input v-model="singleImage" placeholder="nginx:latest 或 ghcr.io/org/app:v1" class="font-mono !text-[13px]" />
            <span class="field-hint">省略前缀时使用 Docker Hub</span>
          </label>

          <fieldset class="field border-0 p-0">
            <legend class="field-label mb-2 p-0">目标架构</legend>
            <div class="platform-options">
              <label v-for="p in platforms" :key="p.value || 'default'" class="platform-option">
                <input v-model="singlePlatform" type="radio" name="single-platform" :value="p.value">
                <span>{{ p.label }}</span>
              </label>
            </div>
          </fieldset>

          <div class="switch-row rounded-xl border border-[var(--line)] p-3.5">
            <div class="switch-copy">
              <strong id="single-compress-label">保留压缩层</strong>
              <small>下载更快、体积更小。若目标环境较旧可关闭。</small>
            </div>
            <Switch v-model:checked="singleCompressed" label="保留压缩层" />
          </div>

          <div aria-live="polite" class="min-h-0">
            <p v-if="singleError" role="alert" class="status-banner error">
              <AlertCircle class="mt-0.5 size-4 shrink-0" />
              {{ singleError }}
            </p>
            <p v-else-if="singleStatus" class="status-banner success">
              <Loader2 v-if="singleLoading" class="mt-0.5 size-4 shrink-0 animate-spin" />
              <CheckCircle2 v-else class="mt-0.5 size-4 shrink-0" />
              {{ singleStatus }}
            </p>
          </div>

          <Button type="submit" size="lg" :disabled="singleLoading">
            <Loader2 v-if="singleLoading" class="size-4 animate-spin" />
            <Download v-else class="size-4" />
            {{ singleLoading ? '准备中…' : '打包并下载' }}
          </Button>
        </form>

        <form v-else class="download-form" @submit.prevent="onBatchSubmit">
          <div class="field">
            <span class="field-label" id="batch-list-label">镜像清单</span>
            <div class="batch-dropzone" :data-dragging="dragging" @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="onDrop">
              <Textarea
                v-model="batchText"
                aria-labelledby="batch-list-label"
                placeholder="nginx:latest&#10;redis:7-alpine&#10;ghcr.io/oras-project/oras:latest&#10;# 以 # 开头的行会被忽略"
                class="!font-mono"
              />
              <div class="dropzone-toolbar">
                <span>{{ uniqueBatchCount }} 个去重镜像{{ dragging ? ' · 松开以导入' : '' }}</span>
                <span>可直接拖入 .txt 清单</span>
              </div>
            </div>
          </div>

          <fieldset class="field border-0 p-0">
            <legend class="field-label mb-2 p-0">目标架构</legend>
            <div class="platform-options">
              <label v-for="p in platforms" :key="p.value || 'default'" class="platform-option">
                <input v-model="batchPlatform" type="radio" name="batch-platform" :value="p.value">
                <span>{{ p.label }}</span>
              </label>
            </div>
          </fieldset>

          <div class="switch-row rounded-xl border border-[var(--line)] p-3.5">
            <div class="switch-copy">
              <strong>保留压缩层</strong>
              <small>使用原始压缩层减少打包时间</small>
            </div>
            <Switch v-model:checked="batchCompressed" label="批量保留压缩层" />
          </div>

          <div aria-live="polite">
            <p v-if="batchError" role="alert" class="status-banner error">
              <AlertCircle class="mt-0.5 size-4 shrink-0" />
              {{ batchError }}
            </p>
            <p v-else-if="batchStatus" class="status-banner success">
              <Loader2 v-if="batchLoading" class="mt-0.5 size-4 shrink-0 animate-spin" />
              <CheckCircle2 v-else class="mt-0.5 size-4 shrink-0" />
              {{ batchStatus }}
            </p>
          </div>

          <Button type="submit" size="lg" :disabled="batchLoading">
            <Loader2 v-if="batchLoading" class="size-4 animate-spin" />
            <Download v-else class="size-4" />
            {{ batchLoading ? '准备中…' : `打包 ${uniqueBatchCount || ''} 个镜像` }}
          </Button>
        </form>

        <aside class="option-summary" aria-label="下载摘要">
          <div class="summary-block">
            <span class="summary-label">当前任务</span>
            <div class="summary-value">
              {{ mode === 'single' ? (singleImage.trim() || '等待输入镜像') : `${uniqueBatchCount} 个镜像` }}
            </div>
          </div>
          <div class="summary-block">
            <span class="summary-label">架构 / 层格式</span>
            <div class="summary-value">{{ activePlatform || 'daemon default' }}</div>
            <p class="field-hint">{{ activeCompressed ? 'gzip 压缩层' : '未压缩层' }}</p>
          </div>
          <div class="summary-block">
            <span class="summary-label">离线环境导入</span>
            <pre class="m-0 overflow-x-auto rounded-lg bg-[var(--terminal)] p-3 font-mono text-xs leading-relaxed text-[var(--terminal-ink)]">docker load -i archive.tar</pre>
            <p class="load-hint">下载的 .tar 归档可直接导入，无需先解压层数据。</p>
          </div>
          <div class="flex items-center gap-2 text-xs text-muted-foreground">
            <Container class="size-4 shrink-0" />
            <span>流式传输，服务器不落盘</span>
          </div>
        </aside>
      </div>
    </div>
  </div>
</template>
