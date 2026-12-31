<script setup lang="ts">
import { ref } from 'vue'
import { AlertCircle, ArrowUpRight, Check, Copy, Link2 } from 'lucide-vue-next'
import RegistryGuide from '@/components/RegistryGuide.vue'
import { copyText } from '@/lib/utils'
import { buildAccelerateResult } from '@/lib/accelerate'
import { modules } from '@/modules'

const origin = window.location.origin
const input = ref('')
const output = ref('')
const outputKind = ref<'download' | 'git'>('download')
const error = ref('')
const copied = ref(false)

function formatLink() {
  error.value = ''
  copied.value = false
  const res = buildAccelerateResult(input.value, origin, modules)
  if (res.kind === 'error') {
    error.value = res.message
    output.value = ''
    return
  }
  output.value = res.text
  outputKind.value = res.kind
}

async function onCopy() {
  if (!output.value) return
  copied.value = await copyText(output.value)
  if (copied.value) window.setTimeout(() => { copied.value = false }, 1800)
}
</script>

<template>
  <div>
    <section class="hero-section">
      <span class="status-badge"><span class="status-badge-dot" />服务运行中</span>
      <h1 class="hero-title">Registry<span>Flow</span></h1>

      <div v-if="modules.github || modules.git || modules.huggingface" class="surface-card link-panel mt-7">
        <form class="link-input-row" @submit.prevent="formatLink">
          <div class="link-input-shell">
            <Link2 class="size-4" />
            <input
              v-model="input"
              type="text"
              spellcheck="false"
              autocorrect="off"
              autocapitalize="off"
              placeholder="粘贴 GitHub / Hugging Face 链接或仓库地址…"
              aria-label="原始资源链接"
            >
          </div>
          <button type="submit" class="btn btn-primary btn-lg">生成加速地址</button>
        </form>
        <p v-if="error" role="alert" class="inline-error"><AlertCircle class="size-3.5 shrink-0" /> {{ error }}</p>

        <Transition name="fade" mode="out-in">
          <div v-if="output && !error" class="result-panel">
            <div class="result-panel-head">
              <span><Check class="size-3.5" /> {{ outputKind === 'git' ? 'Git 克隆命令' : '加速下载链接' }}</span>
            </div>
            <div class="result-panel-body">
              <code>{{ output }}</code>
              <div class="result-actions">
                <button type="button" class="dark-icon-btn" :title="copied ? '已复制' : '复制'" :aria-label="copied ? '已复制' : '复制'" @click="onCopy">
                  <Check v-if="copied" class="size-3.5 text-[#80c29f]" />
                  <Copy v-else class="size-3.5" />
                </button>
                <a v-if="outputKind === 'download'" :href="output" target="_blank" rel="noopener noreferrer" class="dark-icon-btn" aria-label="打开链接" title="打开链接">
                  <ArrowUpRight class="size-3.5" />
                </a>
              </div>
            </div>
          </div>
        </Transition>
      </div>
    </section>

    <RegistryGuide />
  </div>
</template>
