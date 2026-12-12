<script setup lang="ts">
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentSelection, indentWithTab } from '@codemirror/commands'
import { python } from '@codemirror/lang-python'
import { HighlightStyle, bracketMatching, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, Prec } from '@codemirror/state'
import {
  EditorView,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  placeholder as placeholderExtension,
  rectangularSelection,
} from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'

/**
 * Python 代码编辑器：直接封装 CodeMirror 6 的 EditorView（不引第三方包装）。
 * 颜色全部走 CSS 变量，跟随 console 明暗主题（html 的 data-theme）切换，不需要重建编辑器。
 * ⌘/Ctrl+Enter 与 ⌘/Ctrl+S 交给页面的全局快捷键，编辑器里只吞掉默认行为（如 Mod-Enter 插空行）。
 */
defineOptions({ name: 'PythonCodeEditor' })

const props = withDefaults(defineProps<{
  modelValue: string
  readonly?: boolean
  placeholder?: string
  ariaLabel?: string
}>(), {
  readonly: false,
  placeholder: '',
  ariaLabel: '脚本编辑器',
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const host = ref<HTMLDivElement | null>(null)
const view = shallowRef<EditorView | null>(null)
const readOnlyCompartment = new Compartment()

/** 语法高亮（GitHub 配色，明暗两套色值在样式里用 CSS 变量定义）；注释不用斜体，中文斜体会发糊。 */
const pythonHighlight = syntaxHighlighting(HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--cm-keyword)', fontWeight: '600' },
  { tag: [tags.string, tags.docComment], color: 'var(--cm-string)' },
  { tag: tags.comment, color: 'var(--cm-comment)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--cm-number)', fontWeight: '600' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--cm-function)' },
  { tag: [tags.className, tags.definition(tags.variableName)], color: 'var(--cm-class)' },
  { tag: tags.propertyName, color: 'var(--cm-property)' },
  { tag: tags.operator, color: 'var(--cm-operator)' },
  { tag: tags.escape, color: 'var(--cm-number)' },
]))

/** 编辑器外观：13.5px、行高 1.6、等宽字体，底色与边线取 console 的面板令牌。 */
const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: '13.5px',
    color: 'var(--text-primary)',
    backgroundColor: 'var(--cm-background)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-code)', lineHeight: '1.6', overflow: 'auto' },
  '.cm-content': { caretColor: 'var(--text-primary)', padding: '8px 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--text-primary)' },
  '.cm-gutters': {
    backgroundColor: 'var(--cm-background)',
    color: 'var(--text-dim)',
    border: 'none',
    borderRight: '1px solid var(--border-subtle)',
  },
  '.cm-activeLine': { backgroundColor: 'var(--cm-active-line)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--cm-active-line)', color: 'var(--text-secondary)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'var(--cm-selection)',
  },
  '.cm-selectionMatch': { backgroundColor: 'var(--cm-selection-match)' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'var(--cm-selection-match)', outline: '1px solid var(--border-visible)' },
  '.cm-placeholder': { color: 'var(--text-dim)' },
  '.cm-foldPlaceholder': { backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border)', color: 'var(--text-muted)' },
  '.cm-tooltip': {
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-md)',
    backgroundColor: 'var(--bg-elevated)',
    color: 'var(--text-primary)',
  },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--accent-agent-dim)', color: 'var(--text-primary)' },
  '.cm-panels': { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' },
  '.cm-searchMatch': { backgroundColor: 'var(--cm-selection-match)' },
})

/** 页面级快捷键在 document 上监听；这里先吞掉编辑器的同名默认命令，事件仍冒泡给页面。 */
const pageShortcuts = Prec.highest(keymap.of([
  { key: 'Mod-Enter', run: () => true },
  { key: 'Mod-s', run: () => true, preventDefault: true },
]))

function readOnlyExtensions(readonly: boolean) {
  return [EditorState.readOnly.of(readonly), EditorView.editable.of(!readonly)]
}

onMounted(() => {
  if (!host.value) return
  view.value = new EditorView({
    parent: host.value,
    state: EditorState.create({
      doc: props.modelValue,
      extensions: [
        pageShortcuts,
        lineNumbers(),
        foldGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion(),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        highlightSelectionMatches(),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
        python(),
        pythonHighlight,
        editorTheme,
        placeholderExtension(props.placeholder),
        EditorView.contentAttributes.of({ 'aria-label': props.ariaLabel }),
        readOnlyCompartment.of(readOnlyExtensions(props.readonly)),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) emit('update:modelValue', update.state.doc.toString())
        }),
      ],
    }),
  })
})

// 外部改了内容（恢复版本、放弃修改等）时整体替换，光标收在文档范围内
watch(() => props.modelValue, (value) => {
  const current = view.value
  if (!current || value === current.state.doc.toString()) return
  const head = Math.min(current.state.selection.main.head, value.length)
  current.dispatch({ changes: { from: 0, to: current.state.doc.length, insert: value }, selection: { anchor: head } })
})

watch(() => props.readonly, (value) => {
  view.value?.dispatch({ effects: readOnlyCompartment.reconfigure(readOnlyExtensions(value)) })
})

/** 选中第 n 行、滚到视图中部并聚焦（traceback 行号跳转）。 */
function jumpToLine(lineNo: number) {
  const current = view.value
  if (!current) return
  const line = current.state.doc.line(Math.max(1, Math.min(lineNo, current.state.doc.lines)))
  current.dispatch({
    selection: { anchor: line.from, head: line.to },
    effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
  })
  current.focus()
}

/**
 * 格式化：全选后按语法重新缩进，再交给 tidy 整理空白；返回整理后的全文（没有编辑器时原样返回）。
 * tidy 由调用方传入，便于单测。
 */
function format(tidy: (source: string) => string): string {
  const current = view.value
  if (!current) return props.modelValue
  current.dispatch({ selection: { anchor: 0, head: current.state.doc.length } })
  indentSelection({ state: current.state, dispatch: (transaction) => current.dispatch(transaction) })
  const before = current.state.doc.toString()
  const tidied = tidy(before)
  const cursor = Math.min(current.state.selection.main.head, tidied.length)
  if (tidied !== before) {
    current.dispatch({ changes: { from: 0, to: current.state.doc.length, insert: tidied }, selection: { anchor: cursor } })
  } else {
    current.dispatch({ selection: { anchor: cursor } })
  }
  current.focus()
  return tidied
}

function focus() {
  view.value?.focus()
}

defineExpose({ jumpToLine, format, focus })

onBeforeUnmount(() => {
  view.value?.destroy()
  view.value = null
})
</script>

<template>
  <div ref="host" :class="$style.editor" :data-readonly="readonly || undefined" />
</template>

<style module>
/* 缺省是深色（console 的 :root 就是深色令牌），浅色主题换 GitHub light 配色 */
.editor {
  --cm-background: var(--bg-panel);
  --cm-active-line: color-mix(in srgb, var(--text-primary) 5%, transparent);
  --cm-selection: color-mix(in srgb, var(--ui-primary) 28%, transparent);
  --cm-selection-match: color-mix(in srgb, var(--ui-primary) 14%, transparent);
  --cm-keyword: #ff7b72;
  --cm-string: #a5d6ff;
  --cm-comment: #8b949e;
  --cm-number: #79c0ff;
  --cm-function: #d2a8ff;
  --cm-class: #ffa657;
  --cm-property: #7ee787;
  --cm-operator: #ff7b72;

  height: 100%;
  min-height: 0;
}

:global([data-theme='light']) .editor {
  --cm-keyword: #cf222e;
  --cm-string: #0a3069;
  --cm-comment: #6e7781;
  --cm-number: #0550ae;
  --cm-function: #8250df;
  --cm-class: #953800;
  --cm-property: #116329;
  --cm-operator: #cf222e;
}

/* 已发布只读：底色换成更浅一档 */
.editor[data-readonly] {
  --cm-background: var(--bg-surface);
}
</style>
