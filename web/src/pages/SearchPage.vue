<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Check, ChevronLeft, ChevronRight, Copy, Loader2, Search } from 'lucide-vue-next'
import { fetchTags, searchImages, type Repository, type TagInfo } from '@/api'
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
const totalPages = computed(() => Math.max(1, Math.ceil(resultCount.value / pageSize)))

const displayTags = computed(() => {
  const q = tagFilter.value.trim().toLowerCase()
  const matched = !q
    ? tags.value
    : [...tags.value].sort((a, b) => {
        const an = a.name.toLowerCase(), bn = b.name.toLowerCase()
        const score = (s: string) => s === q ? 0 : s.startsWith(q) ? 1 : s.includes(q) ? 2 : 3
        return score(an) - score(bn)
      }).filter(t => t.name.toLowerCase().includes(q))
  return matched.map(tag => ({ tag, archs: formatArchs(tag.images), size: formatSize(tag.full_size) }))
})

function toRepoView(item: Repository): RepoView | null {
  const rawName = item.repo_name || ''
  const namespace = item.namespace || (item.is_official ? 'library' : rawName.includes('/') ? rawName.split('/')[0] : '')
  const name = rawName.replace(/^library\//, '').includes('/') ? rawName.split('/').pop() || '' : rawName.replace(/^library\//, '')
  if (!namespace || !name) return null
  const displayName = item.is_official ? name : item.namespace ? `${item.namespace}/${name}` : rawName.includes('/') ? rawName : `${namespace}/${name}`
  return { raw: item, displayName, namespace, name, fullRepoName: item.is_official ? name : `${namespace}/${name}` }
}

async function runSearch(q: string, page = 1) {
  const trimmed = q.trim()
  if (!trimmed) return
  searching.value = true
  searchError.value = ''
  selected.value = null
  tags.value = []
  tagFilter.value = ''
  try {
    const searchQuery = trimmed.includes('/') ? trimmed.split('/')[0]! : trimmed
    const targetRepo = trimmed.includes('/') ? trimmed.toLowerCase() : ''
    const data = await searchImages(searchQuery, page, pageSize)
    const views = (data.results || []).map(toRepoView).filter((v): v is RepoView => v !== null)
    views.sort((a, b) => {
      if (targetRepo) {
        const am = a.displayName.toLowerCase() === targetRepo, bm = b.displayName.toLowerCase() === targetRepo
        if (am !== bm) return am ? -1 : 1
      }
      if (!!a.raw.is_official !== !!b.raw.is_official) return a.raw.is_official ? -1 : 1
      return (b.raw.pull_count || 0) - (a.raw.pull_count || 0)
    })
    results.value = views
    resultCount.value = data.count ?? views.length
    resultsPage.value = page
  } catch (e) {
    results.value = []
    searchError.value = errorMessage(e, '搜索失败')
  } finally {
    searching.value = false
  }
}

async function onSearch() {
  const q = query.value.trim()
  if (!q) return
  await router.replace({ path: '/search', query: { q } })
  await runSearch(q, 1)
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
  } catch (e) {
    tags.value = []
    tagsError.value = errorMessage(e, '加载标签失败')
  } finally {
    tagsLoading.value = false
  }
}

async function copyPull(tagName?: string) {
  if (!selected.value) return
  const image = tagName ? `${host.value}/${selected.value.fullRepoName}:${tagName}` : `${host.value}/${selected.value.fullRepoName}`
  const ok = await copyText(`docker pull ${image}`)
  if (ok) {
    copiedTag.value = tagName || '*'
    setTimeout(() => { copiedTag.value = '' }, 1600)
  }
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
  <div class="search-clean-page">
    <h1 class="page-title-clean">镜像搜索</h1>
    <form class="search-clean-bar" role="search" @submit.prevent="onSearch">
      <div class="link-input-wrap">
        <Search class="size-4" />
        <input v-model="query" type="search" placeholder="搜索 Docker Hub，例如 nginx、redis…" aria-label="搜索镜像">
        <button type="submit" class="link-submit" :disabled="searching">
          <Loader2 v-if="searching" class="size-3.5 animate-spin" />
          <span v-else>搜索</span>
        </button>
      </div>
    </form>

    <p v-if="searchError" role="alert" class="inline-error mt-4">{{ searchError }}</p>

    <div v-if="results.length" class="search-split">
      <ul class="repo-clean-list" aria-label="搜索结果">
        <li v-for="item in results" :key="`${item.namespace}/${item.name}`">
          <button type="button" class="repo-clean-item" :class="{ active: selected?.namespace === item.namespace && selected?.name === item.name }" @click="loadTagPage(item, 1)">
            <span class="repo-clean-name">
              {{ item.displayName }}
              <span v-if="item.raw.is_official" class="official-dot" title="官方镜像">官方</span>
            </span>
            <span class="repo-clean-pulls">{{ formatNumber(item.raw.pull_count || 0) }}</span>
          </button>
        </li>
      </ul>

      <section class="tags-clean-pane" aria-label="镜像标签">
        <template v-if="selected">
          <div class="tags-clean-head">
            <h2>{{ selected.fullRepoName }}</h2>
            <button type="button" class="text-action" @click="copyPull()">{{ copiedTag === '*' ? '已复制' : '复制地址' }}</button>
          </div>
          <Input v-model="tagFilter" placeholder="筛选标签…" aria-label="筛选标签" class="tags-filter-input" />

          <p v-if="tagsError" class="inline-error mt-3">{{ tagsError }}</p>
          <div v-else-if="tagsLoading" class="py-8 text-center text-muted-foreground"><Loader2 class="mx-auto size-4 animate-spin" /></div>
          <ul v-else class="tag-clean-list">
            <li v-for="{ tag, size } in displayTags" :key="tag.name" class="tag-clean-row">
              <div class="min-w-0">
                <span class="mono font-medium">{{ tag.name }}</span>
                <span class="tag-clean-meta">{{ [size, formatTimeAgo(tag.last_updated)].filter(Boolean).join(' · ') }}</span>
              </div>
              <button type="button" class="icon-button size-8!" :aria-label="`复制 ${tag.name} 拉取命令`" @click="copyPull(tag.name)">
                <Check v-if="copiedTag === tag.name" class="size-3.5 text-primary" />
                <Copy v-else class="size-3.5" />
              </button>
            </li>
            <li v-if="!displayTags.length" class="py-8 text-center text-sm text-muted-foreground">无匹配标签</li>
          </ul>

          <div class="simple-pagination">
            <Button variant="ghost" size="icon" class="size-8!" aria-label="上一页" :disabled="tagsLoading || tagsPage <= 1" @click="selected && loadTagPage(selected, tagsPage - 1)"><ChevronLeft class="size-4" /></Button>
            <span class="mono">{{ tagsPage }}</span>
            <Button variant="ghost" size="icon" class="size-8!" aria-label="下一页" :disabled="tagsLoading || !tagsHasMore" @click="selected && loadTagPage(selected, tagsPage + 1)"><ChevronRight class="size-4" /></Button>
          </div>
        </template>
      </section>
    </div>

    <div v-if="totalPages > 1 && results.length" class="simple-pagination mt-4">
      <Button variant="ghost" size="icon" class="size-8!" aria-label="上一页结果" :disabled="searching || resultsPage <= 1" @click="runSearch(query, resultsPage - 1)"><ChevronLeft class="size-4" /></Button>
      <span class="mono text-xs">{{ resultsPage }} / {{ totalPages }}</span>
      <Button variant="ghost" size="icon" class="size-8!" aria-label="下一页结果" :disabled="searching || resultsPage >= totalPages" @click="runSearch(query, resultsPage + 1)"><ChevronRight class="size-4" /></Button>
    </div>
  </div>
</template>
