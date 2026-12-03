import { readonly, ref, type DeepReadonly, type Ref } from 'vue'

/**
 * 「数据资产变更」广播：人工数据集增、删、改、审批之后调用 notifyDataAssetsChanged()，
 * 资产湖总览等监听方 watch(useDataAssetsVersion()) 后重新拉数据。
 * 参考项目用 window 事件 ontoprompt:data-assets-changed；这里用模块级计数器，同一页面内共享。
 */
const version = ref(0)

export function notifyDataAssetsChanged(): void {
  version.value += 1
}

/** 只读的变更计数；值本身没有含义，只用来触发 watch。 */
export function useDataAssetsVersion(): DeepReadonly<Ref<number>> {
  return readonly(version)
}
