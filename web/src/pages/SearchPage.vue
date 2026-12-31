<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Copy, Layers, Loader2, Search, X } from 'lucide-vue-next'
import {
  fetchTags,
  searchImages,
  type Repository,
  type TagInfo,
} from '@/api'
import { copyText, errorMessage, formatArchs, formatNumber, formatSize, formatTimeAgo } from '@/lib/utils'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'

interface RepoView {
  raw: Repository
  displayName: string
  namespace: string
  name: string
  fullRepoName: string
}

const route = useRoute()
const router = useRouter()

const query = ref('')
const searching = ref(false)
const searchError = ref('')
const results = ref<RepoView[]>([])
const resultCount = ref(0)
const resultsPage = ref(1)
const pageSize = 25

const selected = ref<RepoView | null>(null)
const tagsLoading = ref(false)
const tagsError = ref('')
const tags = ref<TagInfo[]>([])
const tagFilter = ref('')
const tagsPage = ref(1)
const tagsHasMore = ref(false)
const copiedTag = ref('')

const host = computed(() => window.location.host)
const hasResults = computed(() => results.value.length > 0)
const totalPages = computed(() => Math.max(1, Math.ceil(resultCount.value / pageSize)))
const hasMoreResults = computed(() => resultsPage.value < totalPages.value)

const filteredTags = computed(() => {
  const q = tagFilter.value.trim().toLowerCase()
  if (!q) return tags.value
  const exact: TagInfo[] = []
  const starts: TagInfo[] = []
  const includes: TagInfo[] = []
  for (const tag of tags.value) {
    const name = tag.name.toLowerCase()
    if (name === q) exact.push(tag)
    else if (name.startsWith(q)) starts.push(tag)
    else if (name.includes(q)) includes.push(tag)
  }
  return [...exact, ...starts, ...includes]
})

const displayTags = computed(() =>
  filteredTags.value.map(tag => ({
    tag,
    archs: formatArchs(tag.images),
    size: formatSize(tag.full_size),
  })),
)

function toRepoView(item: Repository): RepoView | null {
  const rawName = item.repo_name || ''
  const namespace =
    item.namespace ||
    (item.is_official ? 'library' : rawName.includes('/') ? rawName.split('/')[0] : '')
  const name = rawName.replace(/^library\//, '').includes('/')
    ? rawName.split('/').pop() || ''
    : rawName.replace(/^library\//, '')

  if (!namespace || !name) return null

  const displayName = item.is_official
    ? name
    : item.namespace
      ? `${item.namespace}/${name}`
      : rawName.includes('/')
        ? rawName
        : `${namespace}/${name}`

  return {
    raw: item,
    displayName,
    namespace,
    name,
    fullRepoName: item.is_official ? name : `${namespace}/${name}`,
  }
}

async function runSearch(q: string, page = 1) {
  const trimmed = q.trim()
  if (!trimmed) {
    searchError.value = '请输入搜索关键词'
    return
  }

  searching.value = true
  searchError.value = ''
  selected.value = null
  tags.value = []
  tagsError.value = ''
  tagFilter.value = ''

  try {
    let searchQuery = trimmed
    let targetRepo = ''
    if (trimmed.includes('/')) {
      const [ns] = trimmed.split('/')
      searchQuery = ns
      targetRepo = trimmed.toLowerCase()
    }

    const data = await searchImages(searchQuery, page, pageSize)
    const views = (data.results || [])
      .map(toRepoView)
      .filter((v): v is RepoView => v !== null)

    views.sort((a, b) => {
      if (targetRepo) {
        const aMatch = a.displayName.toLowerCase() === targetRepo || a.fullRepoName.toLowerCase() === targetRepo
        const bMatch = b.displayName.toLowerCase() === targetRepo || b.fullRepoName.toLowerCase() === targetRepo
        if (aMatch && !bMatch) return -1
        if (!aMatch && bMatch) return 1
      }
      if (!!a.raw.is_official !== !!b.raw.is_official) return a.raw.is_official ? -1 : 1
      return (b.raw.pull_count || 0) - (a.raw.pull_count || 0)
    })

    results.value = views
    resultCount.value = data.count ?? views.length
    resultsPage.value = page
    if (views.length === 0) searchError.value = '未找到相关镜像'
  } catch (e) {
    results.value = []
    searchError.value = errorMessage(e, '搜索失败，请稍后重试')
  } finally {
    searching.value = false
  }
}

async function onSearch() {
  const q = query.value.trim()
  if (!q) {
    searchError.value = '请输入搜索关键词'
    return
  }
  await router.replace({ path: '/search', query: { q } })
  await runSearch(q, 1)
}

async function loadResultsPage(page: number) {
  if (page < 1 || page > totalPages.value || searching.value) return
  await runSearch(query.value, page)
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

async function loadTagPage(repo: RepoView, page: number) {
  selected.value = repo
  tagsLoading.value = true
  tagsError.value = ''
  tagsPage.value = page
  if (page === 1) tagFilter.value = ''

  try {
    const data = await fetchTags(repo.namespace, repo.name, page, 100)
    tags.value = data.tags || []
    tagsHasMore.value = !!data.has_more
    if (tags.value.length === 0) tagsError.value = '该镜像暂无可用标签'
  } catch (e) {
    tags.value = []
    tagsError.value = errorMessage(e, '加载标签失败')
  } finally {
    tagsLoading.value = false
  }
}

function backToResults() {
  selected.value = null
  tags.value = []
  tagsError.value = ''
  tagFilter.value = ''
}

async function copyPull(tagName?: string) {
  if (!selected.value) return
  const image = tagName
    ? `${host.value}/${selected.value.fullRepoName}:${tagName}`
    : `${host.value}/${selected.value.fullRepoName}`
  const refName = `docker pull ${image}`
  const ok = await copyText(refName)
  copiedTag.value = ok ? (tagName || '*') : 'error'
  setTimeout(() => { copiedTag.value = '' }, 1800)
}

watch(
  () => route.query.q,
  async (q) => {
    const next = typeof q === 'string' ? q : ''
    if (next === query.value && results.value.length) return
    query.value = next
    if (next) await runSearch(next, 1)
  },
  { immediate: true },
)
</script>

<template>
  <div>
    <section class="search-hero">
      <span class="status-pill"><span class="status-dot" />Docker Hub Catalog</span>
      <h1>镜像搜索</h1>
      <form class="search-bar" role="search" @submit.prevent="onSearch">
        <div class="search-input-shell">
          <Search class="size-4" />
          <Input
            v-model="query"
            type="search"
            placeholder="搜索 nginx、redis 或 library/ubuntu…"
            aria-label="搜索镜像"
          />
        </div>
        <Button type="submit" size="lg" class="rounded-xl" :disabled="searching">
          <Loader2 v-if="searching" class="size-4 animate-spin" />
          <span v-else>搜索</span>
          <span v-if="searching">检索中</span>
        </Button>
      </form>
    </section>

    <div class="search-layout" :class="{ 'no-selection': !selected }">
      <aside class="min-w-0" aria-label="搜索结果">
        <div class="results-meta">
          <span v-if="hasResults">共 {{ formatNumber(resultCount) }} 个仓库 · 第 {{ resultsPage }}/{{ totalPages }} 页</span>
          <span v-else>{{ searchError ? '检索未返回结果' : '输入关键词开始检索' }}</span>
          <button v-if="selected" type="button" class="text-button lg:hidden" @click="backToResults">
            收起标签
          </button>
        </div>

        <div v-if="searching && !results.length" class="space-y-2.5" aria-busy="true">
          <div v-for="i in 6" :key="i" class="skeleton h-24" />
        </div>

        <p v-else-if="searchError" class="status-banner error" role="alert">
          <Search class="mt-0.5 size-4 shrink-0" />
          {{ searchError }}
        </p>

        <template v-else-if="hasResults">
          <div class="repo-list">
            <button
              v-for="item in results"
              :key="`${item.namespace}/${item.name}`"
              type="button"
              class="repo-item"
              :class="{ selected: selected?.namespace === item.namespace && selected?.name === item.name }"
              :aria-pressed="selected?.namespace === item.namespace && selected?.name === item.name"
              @click="loadTagPage(item, 1)"
            >
              <div class="repo-item-head">
                <span class="repo-name">{{ item.displayName }}</span>
                <span v-if="item.raw.is_official" class="tag-badge">官方</span>
                <span class="repo-stats">
                  <span v-if="item.raw.star_count">★ {{ formatNumber(item.raw.star_count) }}</span>
                  <span v-if="item.raw.pull_count">↓ {{ formatNumber(item.raw.pull_count) }}</span>
                </span>
              </div>
              <p class="repo-desc">{{ item.raw.short_description || '暂无描述' }}</p>
            </button>
          </div>

          <div v-if="totalPages > 1" class="pagination">
            <Button variant="outline" size="icon" class="!size-9" aria-label="上一页" :disabled="searching || resultsPage <= 1" @click="loadResultsPage(resultsPage - 1)">
              <ChevronLeft class="size-4" />
            </Button>
            <span class="min-w-20 text-center font-mono text-xs">{{ resultsPage }} / {{ totalPages }}</span>
            <Button variant="outline" size="icon" class="!size-9" aria-label="下一页" :disabled="searching || !hasMoreResults" @click="loadResultsPage(resultsPage + 1)">
              <ChevronRight class="size-4" />
            </Button>
          </div>
        </template>
      </aside>

      <section v-if="selected" class="tags-panel" aria-label="镜像标签">
        <div class="tags-head">
          <button type="button" class="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground" @click="backToResults">
            <ArrowLeft class="size-3.5" /> 返回结果
          </button>
          <div class="tags-title-row">
            <h2>{{ selected.fullRepoName }}</h2>
            <span v-if="selected.raw.is_official" class="tag-badge">官方镜像</span>
          </div>
          <p>{{ selected.raw.short_description || '暂无描述' }}</p>

          <div class="tags-toolbar">
            <div class="relative min-w-0 flex-1">
              <Input v-model="tagFilter" placeholder="筛选当前页标签…" aria-label="筛选标签" class="pr-9 font-mono !text-xs" />
              <button
                v-if="tagFilter"
                type="button"
                class="icon-button absolute right-1 top-1/2 size-7 -translate-y-1/2"
                aria-label="清空标签筛选"
                @click="tagFilter = ''"
              >
                <X class="size-3.5" />
              </button>
            </div>
            <Button variant="outline" size="sm" class="h-11" @click="copyPull()">
              <Copy class="size-3.5" />
              <span class="hidden sm:inline">复制仓库地址</span>
            </Button>
          </div>
        </div>

        <p v-if="tagsError" class="status-banner error mt-4" role="alert">{{ tagsError }}</p>
        <div v-else-if="tagsLoading" class="space-y-2 pt-4" aria-busy="true">
          <div v-for="i in 6" :key="i" class="skeleton h-16" />
        </div>
        <div v-else-if="displayTags.length === 0" class="empty-state">
          <Layers class="mx-auto size-8" />
          <h3>没有匹配的标签</h3>
          <p>尝试清空筛选条件或切换分页。</p>
        </div>
        <div v-else class="pt-1">
          <div v-for="{ tag, archs, size } in displayTags" :key="tag.name" class="tag-row">
            <div class="min-w-0">
              <p class="tag-name m-0">{{ tag.name }}</p>
              <p class="tag-meta m-0">
                <template v-if="size">{{ size }} · </template>
                {{ formatTimeAgo(tag.last_updated) }}
              </p>
              <div v-if="archs.length" class="arch-list">
                <span v-for="arch in archs" :key="arch" class="arch-chip">{{ arch }}</span>
              </div>
            </div>
            <Button variant="outline" size="sm" class="shrink-0" @click="copyPull(tag.name)">
              <Check v-if="copiedTag === tag.name" class="size-3.5 text-primary" />
              <Copy v-else class="size-3.5" />
              {{ copiedTag === tag.name ? '已复制' : '复制' }}
            </Button>
          </div>

          <div class="pagination">
            <Button variant="outline" size="icon" class="!size-9" aria-label="上一页标签" :disabled="tagsLoading || tagsPage <= 1" @click="loadTagPage(selected, tagsPage - 1)">
              <ChevronLeft class="size-4" />
            </Button>
            <span class="min-w-20 text-center font-mono text-xs">第 {{ tagsPage }} 页</span>
            <Button variant="outline" size="icon" class="!size-9" aria-label="下一页标签" :disabled="tagsLoading || !tagsHasMore" @click="loadTagPage(selected, tagsPage + 1)">
              <ChevronRight class="size-4" />
            </Button>
          </div>
        </div>
      </section>

      <section v-else-if="!hasResults && !searching && !searchError" class="empty-state surface-card hidden lg:block" aria-hidden="true" />
    </div>
  </div>
</template>
