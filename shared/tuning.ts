// 可调参数的通用写法：一个参数有默认值、范围和说明。各面板的参数表在 panels.ts 登记。
export interface Param { value: number; min: number; max: number; step: number; label: string }
export type Params<K extends string = string> = Record<K, Param>;
export const param = (value: number, min: number, max: number, step: number, label: string): Param => ({ value, min, max, step, label });

export const defaultsOf = <K extends string>(params: Params<K>) => Object.fromEntries((Object.keys(params) as K[]).map((k) => [k, params[k].value])) as Record<K, number>;

/** 改一个参数，超出范围就夹住；名称或数值非法则返回 false */
export function setIn<K extends string>(params: Params<K>, config: Record<K, number>, key: unknown, value: unknown) {
  if (typeof key !== 'string' || !Object.hasOwn(params, key) || !Number.isFinite(value)) return false;
  const { min, max } = params[key as K];
  config[key as K] = Math.max(min, Math.min(max, value as number));
  return true;
}
