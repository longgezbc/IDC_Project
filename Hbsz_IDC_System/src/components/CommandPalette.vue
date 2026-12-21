<template>
  <Teleport to="body">
    <Transition name="cmd-fade">
      <div
        v-if="visible"
        class="cmd-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
        @click.self="close"
      >
        <Transition name="cmd-panel">
          <div
            v-if="visible"
            ref="panelRef"
            class="cmd-panel"
            role="combobox"
            aria-expanded="true"
            aria-haspopup="listbox"
          >
            <!-- 搜索输入 -->
            <div class="cmd-input-wrap">
              <el-icon class="cmd-input-icon"><Search /></el-icon>
              <input
                ref="inputRef"
                v-model="query"
                type="text"
                class="cmd-input"
                placeholder="输入命令、页面名称或关键词…"
                aria-label="搜索命令"
                autocomplete="off"
                spellcheck="false"
                @keydown="handleKeydown"
              >
              <kbd class="cmd-kbd-hint">ESC</kbd>
            </div>

            <!-- 命令列表 -->
            <div
              ref="listRef"
              class="cmd-list"
              role="listbox"
              aria-label="命令列表"
            >
              <template v-if="flatItems.length">
                <div
                  v-for="group in groupedItems"
                  :key="group.label"
                >
                  <div
                    v-if="group.items.length"
                    class="cmd-group"
                  >
                    <div class="cmd-group-label">{{ group.label }}</div>
                    <button
                      v-for="item in group.items"
                      :key="item.id"
                      :ref="el => setItemRef(el, item)"
                      class="cmd-item"
                      :class="{ 'is-active': isActive(item) }"
                      role="option"
                      :aria-selected="isActive(item)"
                      tabindex="-1"
                      @mouseenter="activeIndex = flatIndex(item)"
                      @click="execute(item)"
                    >
                      <span class="cmd-item-icon">
                        <el-icon v-if="item.icon"><component :is="item.icon" /></el-icon>
                        <span v-else class="cmd-item-dot" />
                      </span>
                      <span class="cmd-item-label" v-html="highlight(item.label)" />
                      <span
                        v-if="item.hint"
                        class="cmd-item-hint"
                      >{{ item.hint }}</span>
                      <el-icon
                        v-if="isActive(item)"
                        class="cmd-item-active-icon"
                      ><ArrowRight />
                      </el-icon>
                    </button>
                  </div>
                </div>
              </template>
              <!-- 业务搜索加载态 -->
              <div v-else-if="searchLoading" class="cmd-empty">
                <el-icon class="cmd-spin"><Loading /></el-icon>
                <span>搜索中…</span>
              </div>
              <!-- 无结果 -->
              <div v-else class="cmd-empty">
                <span class="cmd-empty-icon">⌘</span>
                <span>未找到「{{ query }}」相关的命令或结果</span>
              </div>
            </div>

            <!-- 底部快捷键提示 -->
            <div class="cmd-footer">
              <span class="cmd-footer-item">
                <kbd>↑</kbd><kbd>↓</kbd> 选择
              </span>
              <span class="cmd-footer-item">
                <kbd>↵</kbd> 执行
              </span>
              <span class="cmd-footer-item">
                <kbd>ESC</kbd> 关闭
              </span>
              <span class="cmd-footer-spacer" />
              <span class="cmd-footer-brand">IDC 命令面板</span>
            </div>
          </div>
        </Transition>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
/**
 * CommandPalette 命令面板（Ctrl/Cmd+K 唤起）
 *
 * 工具型后台的「专业感」核心组件：聚合路由导航、快捷操作与业务搜索于一个
 * 键盘优先的浮层。与 MainLayout 顶部搜索框互补——顶部搜索框面向业务数据
 * （项目/文档/客户）的查询，命令面板则是「导航 + 操作」的中枢，可一处直达
 * 任意页面与高频操作，减少侧边栏多层点击。
 *
 * 命令来源：
 *   1. 路由导航：自动从 vue-router 的路由表构建（过滤 hidden、按权限过滤），
 *      每条含 icon/title/menuGroup，匹配路由 meta.icon 全局注册的图标组件名。
 *   2. 内置操作：刷新当前页、切换全屏。
 *   3. 外部操作：通过 actions prop 注入（如新建项目、退出登录等需业务上下文的操作）。
 *   4. 业务搜索：输入 ≥1 字符时调用 searchApi，结果实时并入列表（带加载态）。
 *
 * 键盘交互：↑/↓ 移动选中、Enter 执行、Esc 关闭、输入即时模糊匹配本地命令。
 *
 * 无障碍：role=dialog/combobox/listbox、aria-selected、focus trap（输入框常驻焦点）、
 * prefers-reduced-motion 降级动画。
 */
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { Search, Loading, ArrowRight } from '@element-plus/icons-vue'
import { searchApi } from '@/api/search'
import { hasPermission, isAdmin } from '@/utils/permission'

const props = defineProps({
  /** 双向控制显隐 */
  visible: { type: Boolean, default: false },
  /**
   * 外部业务操作列表
   * @type {Array<{id:string,label:string,icon?:string,group?:string,keywords?:string,hint?:string,handler:Function}>}
   */
  actions: { type: Array, default: () => [] }
})

const emit = defineEmits(['update:visible'])

const router = useRouter()
const query = ref('')
const activeIndex = ref(0)
const searchLoading = ref(false)
const searchResults = ref([])
const inputRef = ref(null)
const panelRef = ref(null)
const listRef = ref(null)
const itemRefs = new Map()

/** 收集列表项 DOM 引用，供滚动到可视区使用 */
function setItemRef(el, item) {
  if (el) itemRefs.set(item.id, el)
}

// ===== 命令构建 =====

/**
 * 从路由表构建导航命令
 * - 过滤 hidden 路由（详情/编辑页）
 * - 按 meta.permission 权限过滤（字符串须满足、数组满足任一、缺省仅需登录态、管理员放行）
 * - 复用路由 meta.icon（Element Plus 全局注册的图标组件名）
 */
const navCommands = computed(() => {
  const mainRoute = router.options.routes.find(r => r.path === '/')
  if (!mainRoute || !mainRoute.children) return []
  const cmds = []
  for (const child of mainRoute.children) {
    const meta = child.meta || {}
    if (meta.hidden) continue
    if (!meta.title) continue
    // 权限过滤
    const required = meta.permission
    if (required && !hasPermission(required) && !isAdmin()) continue
    cmds.push({
      id: `nav:${child.path}`,
      label: meta.title,
      icon: meta.icon || 'Document',
      group: meta.menuGroup || '页面导航',
      keywords: `${meta.title} ${meta.menuGroup || ''} ${child.path}`,
      hint: meta.menuGroup || '',
      type: 'nav',
      path: `/${child.path}`
    })
  }
  return cmds
})

/** 内置通用操作（刷新/全屏） */
const builtinActions = computed(() => [
  {
    id: 'act:refresh',
    label: '刷新当前页',
    icon: 'Refresh',
    group: '快捷操作',
    keywords: '刷新 refresh reload 重载',
    hint: 'F5',
    type: 'action',
    handler: () => {
      // keep-alive 缓存下，最可靠的刷新是整页重载（保留当前 URL）
      window.location.reload()
    }
  },
  {
    id: 'act:fullscreen',
    label: '切换全屏',
    icon: 'FullScreen',
    group: '快捷操作',
    keywords: '全屏 fullscreen 最大化',
    hint: 'F11',
    type: 'action',
    handler: () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen()
      else document.exitFullscreen()
    }
  }
])

/** 外部注入的业务操作（退出登录、新建项目等） */
const externalActions = computed(() =>
  props.actions.map(a => ({
    ...a,
    type: 'action',
    group: a.group || '快捷操作',
    keywords: a.keywords || a.label
  }))
)

/** 业务搜索结果命令 */
const searchCommands = computed(() =>
  searchResults.value.map(s => ({
    id: `search:${s.module}:${s.id}`,
    label: s.value,
    icon: s.module === 'project' ? 'Folder' : s.module === 'document' ? 'Document' : 'OfficeBuilding',
    group: '搜索结果',
    keywords: s.value,
    hint: s.type,
    type: 'search',
    raw: s
  }))
)

/** 本地命令（导航 + 操作）参与模糊匹配 */
const localCommands = computed(() => [
  ...navCommands.value,
  ...builtinActions.value,
  ...externalActions.value
])

/**
 * 模糊匹配：大小写不敏感的 includes 匹配
 * 空查询时返回全部本地命令（不包含远程搜索结果）
 */
function matchLocal(list, q) {
  if (!q) return list
  const ql = q.toLowerCase()
  return list.filter(c =>
    c.label.toLowerCase().includes(ql) ||
    (c.keywords && c.keywords.toLowerCase().includes(ql))
  )
}

/** 当前过滤后的本地命令 */
const filteredLocal = computed(() => matchLocal(localCommands.value, query.value))

/** 全部可见命令（本地 + 搜索结果），按分组聚合 */
const groupedItems = computed(() => {
  const all = [...filteredLocal.value, ...searchCommands.value]
  const groupOrder = ['页面导航', '快捷操作', '搜索结果']
  const map = new Map()
  for (const item of all) {
    const g = item.group || '其他'
    if (!map.has(g)) map.set(g, [])
    map.get(g).push(item)
  }
  // 按 groupOrder 排序，未列出的追加到末尾
  return groupOrder
    .filter(g => map.has(g))
    .concat([...map.keys()].filter(g => !groupOrder.includes(g)))
    .map(label => ({ label, items: map.get(label) }))
})

/** 扁平化列表（用于索引计算与键盘导航） */
const flatItems = computed(() =>
  groupedItems.value.flatMap(g => g.items)
)

function flatIndex(item) {
  return flatItems.value.findIndex(i => i.id === item.id)
}
function isActive(item) {
  return flatIndex(item) === activeIndex.value
}

// ===== 远程业务搜索（防抖） =====
let searchTimer = null
watch(query, (q) => {
  // 重置选中
  activeIndex.value = 0
  clearTimeout(searchTimer)
  searchResults.value = []
  if (!q || q.trim().length < 1) {
    searchLoading.value = false
    return
  }
  searchLoading.value = true
  searchTimer = setTimeout(async () => {
    try {
      const res = await searchApi.search(q.trim(), 4)
      const data = res.data || {}
      const list = []
      if (data.projects) data.projects.forEach(p => list.push({ ...p, module: 'project', type: '项目' }))
      if (data.documents) data.documents.forEach(d => list.push({ ...d, module: 'document', type: '文档' }))
      if (data.customers) data.customers.forEach(c => list.push({ ...c, module: 'customer', type: '客户' }))
      searchResults.value = list
    } catch (e) {
      searchResults.value = []
    } finally {
      searchLoading.value = false
    }
  }, 250)
})

// ===== 选中索引边界保护 =====
watch(flatItems, (list) => {
  if (activeIndex.value >= list.length) activeIndex.value = Math.max(0, list.length - 1)
})

// ===== 高亮匹配片段 =====
function escapeReg(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
function highlight(label) {
  const safe = escapeHtml(label)
  const q = query.value.trim()
  if (!q) return safe
  const re = new RegExp(`(${escapeReg(escapeHtml(q))})`, 'ig')
  return safe.replace(re, '<mark class="cmd-mark">$1</mark>')
}

// ===== 键盘导航 =====
function handleKeydown(e) {
  const list = flatItems.value
  if (!list.length && e.key !== 'Escape') return
  switch (e.key) {
    case 'ArrowDown':
      e.preventDefault()
      activeIndex.value = (activeIndex.value + 1) % list.length
      scrollActiveIntoView()
      break
    case 'ArrowUp':
      e.preventDefault()
      activeIndex.value = (activeIndex.value - 1 + list.length) % list.length
      scrollActiveIntoView()
      break
    case 'Enter': {
      e.preventDefault()
      const item = list[activeIndex.value]
      if (item) execute(item)
      break
    }
    case 'Escape':
      e.preventDefault()
      close()
      break
  }
}

/** 将选中项滚动到列表可视区 */
function scrollActiveIntoView() {
  nextTick(() => {
    const list = flatItems.value
    const item = list[activeIndex.value]
    if (!item) return
    const el = itemRefs.get(item.id)
    if (el && listRef.value) {
      const listRect = listRef.value.getBoundingClientRect()
      const elRect = el.getBoundingClientRect()
      if (elRect.bottom > listRect.bottom) {
        listRef.value.scrollTop += elRect.bottom - listRect.bottom + 4
      } else if (elRect.top < listRect.top) {
        listRef.value.scrollTop -= listRect.top - elRect.top + 4
      }
    }
  })
}

// ===== 执行命令 =====
function execute(item) {
  if (!item) return
  switch (item.type) {
    case 'nav':
      router.push(item.path)
      close()
      break
    case 'search':
      if (item.raw.module === 'project') router.push(`/projects/${item.raw.id}`)
      else if (item.raw.module === 'document') router.push(`/documents?id=${item.raw.id}`)
      else if (item.raw.module === 'customer') router.push(`/customers/${item.raw.id}`)
      close()
      break
    case 'action':
      close()
      nextTick(() => item.handler && item.handler())
      break
  }
}

// ===== 显隐与焦点管理 =====
function close() {
  emit('update:visible', false)
}

watch(() => props.visible, (v) => {
  if (v) {
    query.value = ''
    activeIndex.value = 0
    searchResults.value = []
    searchLoading.value = false
    nextTick(() => inputRef.value && inputRef.value.focus())
  }
})

/** 全局快捷键：Ctrl/Cmd + K 唤起/关闭 */
function onGlobalKeydown(e) {
  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault()
    emit('update:visible', !props.visible)
  }
}

onMounted(() => {
  window.addEventListener('keydown', onGlobalKeydown)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKeydown)
  clearTimeout(searchTimer)
})
</script>

<style scoped>
/* ===== 遮罩：毛玻璃 + 暗化 ===== */
.cmd-overlay {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 12vh;
  background: rgba(10, 20, 40, 0.28);
  backdrop-filter: blur(6px) saturate(1.1);
  -webkit-backdrop-filter: blur(6px) saturate(1.1);
}

/* ===== 面板 ===== */
.cmd-panel {
  width: min(640px, 92vw);
  max-height: 70vh;
  display: flex;
  flex-direction: column;
  background: var(--bg-card, #fff);
  border-radius: var(--radius-lg, 12px);
  box-shadow: 0 24px 64px -12px rgba(10, 20, 40, 0.4),
              0 0 0 1px rgba(255, 255, 255, 0.06) inset;
  overflow: hidden;
  transform-origin: top center;
}

/* ===== 输入区 ===== */
.cmd-input-wrap {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border-light, #f3f4f6);
}

.cmd-input-icon {
  font-size: 20px;
  color: var(--text-secondary, #595f6b);
  flex-shrink: 0;
}

.cmd-input {
  flex: 1;
  border: none;
  outline: none;
  background: transparent;
  font-size: 16px;
  color: var(--text-primary, #1f2937);
  font-family: inherit;
}
.cmd-input::placeholder {
  color: var(--text-placeholder, #6b7280);
}

.cmd-kbd-hint {
  flex-shrink: 0;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary, #595f6b);
  background: var(--bg-hover, #f9fafc);
  border: 1px solid var(--border-color, #e5e7eb);
  border-radius: var(--radius-sm, 4px);
  letter-spacing: 0.5px;
}

/* ===== 列表 ===== */
.cmd-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  scroll-behavior: smooth;
}

.cmd-group {
  margin-bottom: 4px;
}

.cmd-group-label {
  padding: 8px 12px 4px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-placeholder, #6b7280);
  letter-spacing: 0.8px;
  text-transform: uppercase;
}

.cmd-item {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 10px 12px;
  border: none;
  background: transparent;
  border-radius: var(--radius-base, 6px);
  cursor: pointer;
  text-align: left;
  font-family: inherit;
  font-size: 14px;
  color: var(--text-primary, #1f2937);
  transition: background var(--dur-fast, 160ms) var(--ease-out-quart, cubic-bezier(0.25,1,0.5,1)),
              color var(--dur-fast, 160ms);
}

.cmd-item.is-active {
  background: linear-gradient(90deg, rgba(24, 144, 255, 0.1), rgba(24, 144, 255, 0.03));
  color: var(--primary-color, #1890ff);
}

.cmd-item-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: var(--bg-hover, #f9fafc);
  color: var(--text-secondary, #595f6b);
  flex-shrink: 0;
  font-size: 15px;
}
.cmd-item.is-active .cmd-item-icon {
  background: rgba(24, 144, 255, 0.14);
  color: var(--primary-color, #1890ff);
}
.cmd-item-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.5;
}

.cmd-item-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cmd-item-hint {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-placeholder, #6b7280);
  padding: 1px 6px;
  background: var(--bg-hover, #f9fafc);
  border-radius: var(--radius-sm, 4px);
}
.cmd-item.is-active .cmd-item-hint {
  color: var(--primary-color, #1890ff);
  background: rgba(24, 144, 255, 0.08);
}

.cmd-item-active-icon {
  flex-shrink: 0;
  font-size: 13px;
  color: var(--primary-color, #1890ff);
  opacity: 0.7;
}

/* 匹配高亮 */
:deep(.cmd-mark) {
  background: transparent;
  color: var(--primary-color, #1890ff);
  font-weight: 700;
}

/* ===== 空状态 ===== */
.cmd-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 40px 20px;
  color: var(--text-placeholder, #6b7280);
  font-size: 13px;
}
.cmd-empty-icon {
  font-size: 28px;
  opacity: 0.4;
}
.cmd-spin {
  font-size: 22px;
  animation: cmd-spin 1s linear infinite;
  color: var(--primary-color, #1890ff);
}
@keyframes cmd-spin {
  to { transform: rotate(360deg); }
}

/* ===== 底部 ===== */
.cmd-footer {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 10px 20px;
  border-top: 1px solid var(--border-light, #f3f4f6);
  background: var(--bg-hover, #f9fafc);
  font-size: 11px;
  color: var(--text-placeholder, #6b7280);
}
.cmd-footer-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.cmd-footer kbd {
  padding: 1px 5px;
  font-size: 10px;
  font-family: var(--font-numeric, monospace);
  background: var(--bg-card, #fff);
  border: 1px solid var(--border-color, #e5e7eb);
  border-radius: 3px;
  box-shadow: 0 1px 0 var(--border-color, #e5e7eb);
}
.cmd-footer-spacer { flex: 1; }
.cmd-footer-brand {
  font-weight: 600;
  letter-spacing: 0.5px;
  opacity: 0.7;
}

/* ===== 过渡动画 ===== */
.cmd-fade-enter-active,
.cmd-fade-leave-active {
  transition: opacity var(--dur-base, 260ms) var(--ease-out-quart, cubic-bezier(0.25,1,0.5,1));
}
.cmd-fade-enter-from,
.cmd-fade-leave-to {
  opacity: 0;
}

.cmd-panel-enter-active {
  transition: opacity var(--dur-base, 260ms) var(--ease-out-quart, cubic-bezier(0.25,1,0.5,1)),
              transform var(--dur-base, 260ms) var(--ease-spring, cubic-bezier(0.34,1.56,0.64,1));
}
.cmd-panel-leave-active {
  transition: opacity var(--dur-fast, 160ms), transform var(--dur-fast, 160ms);
}
.cmd-panel-enter-from {
  opacity: 0;
  transform: translateY(-16px) scale(0.96);
}
.cmd-panel-leave-to {
  opacity: 0;
  transform: translateY(-8px) scale(0.98);
}

/* ===== 无障碍：减弱动效降级 ===== */
@media (prefers-reduced-motion: reduce) {
  .cmd-fade-enter-active,
  .cmd-fade-leave-active,
  .cmd-panel-enter-active,
  .cmd-panel-leave-active {
    transition-duration: 0.01ms !important;
  }
  .cmd-spin { animation: none !important; }
}
</style>
