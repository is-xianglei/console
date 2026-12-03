import { describe, expect, it } from 'vitest'
import { nextTick, watch } from 'vue'
import { notifyDataAssetsChanged, useDataAssetsVersion } from './useDataAssets'

describe('数据资产变更广播', () => {
  it('每次通知计数加一，监听方都能收到', async () => {
    const first = useDataAssetsVersion()
    const second = useDataAssetsVersion()
    const start = first.value
    const seen: number[] = []
    const stop = watch(second, (value) => seen.push(value))
    notifyDataAssetsChanged()
    await nextTick()
    notifyDataAssetsChanged()
    await nextTick()
    stop()
    expect(first.value).toBe(start + 2)
    expect(seen).toEqual([start + 1, start + 2])
  })
})
