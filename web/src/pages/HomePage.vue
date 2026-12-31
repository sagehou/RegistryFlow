<script setup lang="ts">
import { computed, ref } from 'vue'
import { AlertCircle, ArrowUpRight, Box, Check, Copy, FileCode2, GitBranch, Link2, Sparkles } from 'lucide-vue-next'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import RegistryGuide from '@/components/RegistryGuide.vue'
import { copyText } from '@/lib/utils'
import { buildAccelerateResult } from '@/lib/accelerate'
import { modules } from '@/modules'

const origin = window.location.origin
const originHost = window.location.host
const input = ref('')
const output = ref('')
const outputKind = ref<'download' | 'git'>('download')
const outputLabel = ref('加速链接已就绪')
const error = ref('')
const copied = ref(false)

const features = computed(() => ([
  { icon: FileCode2, label: 'GitHub 文件与归档', active: modules.github },
  { icon: GitBranch, label: 'Git 只读拉取', active: modules.git },
  { icon: Box, label: 'Docker 镜像代理', active: modules.registry },
  { icon: Sparkles, label: 'Hugging Face 模型', active: modules.huggingface },
] as const).filter(feature => feature.active))

const samples = [
  { label: '源码归档', value: 'https://github.com/sagehou/RegistryFlow/archive/refs/heads/main.tar.gz' },
  { label: 'Raw 文件', value: 'https://raw.githubusercontent.com/octocat/Hello-World/master/README' },
  { label: 'Git 仓库', value: 'https://github.com/octocat/Hello-World.git' },
  { label: '模型文件', value: 'https://huggingface.co/google-bert/bert-base-uncased/resolve/main/config.json' },
]

function formatLink(value?: string) {
  if (value !== undefined) input.value = value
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
  outputLabel.value = res.label
}

async function onCopy() {
  if (!output.value) return
  copied.value = await copyText(output.value)
  if (copied.value) window.setTimeout(() => { copied.value = false }, 1800)
}

function onOpen() {
  if (!output.value || outputKind.value !== 'download') return
  window.open(output.value, '_blank', 'noopener,noreferrer')
}
</script>

<template>
  <div>
    <section class="hero">
      <div class="hero-topline">
        <span class="status-pill">
          <span class="status-dot" aria-hidden="true" />
          加速通道可用
        </span>
        <span class="mono-meta">{{ originHost }}</span>
      </div>

      <h1 class="hero-title">Registry<span>Flow</span></h1>
      <p class="hero-lead">镜像、代码与模型文件，走一条更近的路。</p>
      <p class="hero-sub">一个自托管入口连接容器仓库、GitHub 与 Hugging Face。无需数据库，流式转发。</p>

      <div v-if="features.length" class="capability-strip" aria-label="已启用服务">
        <span v-for="item in features" :key="item.label" class="capability-item">
          <component :is="item.icon" class="size-3.5" />
          {{ item.label }}
        </span>
      </div>
    </section>

    <section v-if="modules.github || modules.git || modules.huggingface" class="workbench" aria-labelledby="link-title">
      <div class="section-heading">
        <div class="section-title-group">
          <span class="section-index">01 / Link Accelerator</span>
          <h2 id="link-title">文件与仓库加速</h2>
          <p>文件直链生成下载地址，Git 仓库生成 clone 命令</p>
        </div>
        <span class="mono-meta hidden sm:inline">HTTPS / Git Smart HTTP</span>
      </div>

      <div class="surface-card url-composer">
        <form class="composer-row" @submit.prevent="formatLink()">
          <div class="composer-input-wrap">
            <Link2 class="size-4" />
            <Input
              v-model="input"
              aria-label="原始资源链接"
              placeholder="粘贴 Release 附件直链、Raw 文件或 .git 仓库地址"
              class="!h-12 rounded-xl !bg-[var(--surface-raised)]"
            />
          </div>
          <Button type="submit" size="lg" class="rounded-xl px-6">
            生成加速地址
          </Button>
        </form>

        <p v-if="error" role="alert" class="field-error">
          <AlertCircle class="size-3.5" />
          {{ error }}
        </p>

        <Transition name="fade" mode="out-in">
          <div v-if="output && !error" class="result-box">
            <div class="result-box-header">
              <span class="inline-flex items-center gap-1.5"><Check class="size-3.5 text-[#7ac29b]" /> {{ outputLabel }}</span>
              <span>{{ outputKind === 'git' ? 'Smart HTTP 只读' : '流式转发' }}</span>
            </div>
            <p class="result-url">{{ output }}</p>
            <div class="result-actions">
              <Button size="sm" variant="outline" class="dark-code-btn" @click="onCopy">
                <Check v-if="copied" class="size-3.5 text-[#7ac29b]" />
                <Copy v-else class="size-3.5" />
                {{ copied ? '已复制' : outputKind === 'git' ? '复制命令' : '复制链接' }}
              </Button>
              <Button v-if="outputKind === 'download'" size="sm" variant="outline" class="dark-code-btn" @click="onOpen">
                <ArrowUpRight class="size-3.5" />
                打开链接
              </Button>
            </div>
          </div>
        </Transition>

        <div class="sample-row">
          <span class="text-xs text-muted-foreground">试试：</span>
          <button
            v-for="s in samples"
            :key="s.label"
            type="button"
            class="sample-chip"
            @click="formatLink(s.value)"
          >
            {{ s.label }}
          </button>
        </div>
      </div>
    </section>

    <RegistryGuide />
  </div>
</template>
