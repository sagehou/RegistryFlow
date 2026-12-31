<script setup lang="ts">
import { ref } from 'vue'
import { AlertCircle, ArrowUpRight, Check, Copy, Link2 } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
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
const busy = ref(false)

async function formatLink() {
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
  busy.value = true
  copied.value = await copyText(output.value)
  busy.value = false
  if (copied.value) window.setTimeout(() => { copied.value = false }, 1800)
}
</script>

<template>
  <div>
    <section class="hero-clean">
      <h1 class="hero-title-clean">RegistryFlow</h1>
      <form v-if="modules.github || modules.git || modules.huggingface" class="link-form" @submit.prevent="formatLink">
        <div class="link-input-wrap">
          <Link2 class="size-4" />
          <input
            v-model="input"
            type="text"
            placeholder="粘贴 GitHub 或 Hugging Face 文件链接、Release 直链或仓库地址"
            aria-label="原始资源链接"
            spellcheck="false"
            autocorrect="off"
            autocapitalize="off"
          >
          <button type="submit" class="link-submit">生成</button>
        </div>
        <p v-if="error" role="alert" class="inline-error">
          <AlertCircle class="size-3.5 shrink-0" />
          {{ error }}
        </p>
      </form>

      <Transition name="fade" mode="out-in">
        <div v-if="output && !error" class="output-strip">
          <code>{{ output }}</code>
          <div class="output-actions">
            <button type="button" class="icon-button" :aria-label="copied ? '已复制' : '复制'" :title="copied ? '已复制' : '复制'" @click="onCopy">
              <Check v-if="copied" class="size-4 text-primary" />
              <Copy v-else class="size-4" />
            </button>
            <a v-if="outputKind === 'download'" :href="output" target="_blank" rel="noopener noreferrer" class="icon-button" aria-label="打开链接" title="打开链接">
              <ArrowUpRight class="size-4" />
            </a>
          </div>
        </div>
      </Transition>
    </section>

    <RegistryGuide />
  </div>
</template>
