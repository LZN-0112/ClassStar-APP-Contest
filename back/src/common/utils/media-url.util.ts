const LEGACY_DATA_IMAGE_RE = /^data:image\//i;

/** 判断字段是否为历史遗留的 base64 图片数据 */
export function isLegacyBase64Image(value?: string | null): boolean {
  return typeof value === 'string' && LEGACY_DATA_IMAGE_RE.test(value);
}

/**
 * 读取接口输出的媒体地址统一出口：
 * 历史遗留的 base64 图片在完成迁移前不返回给客户端，避免大段文本拖慢接口；
 * 迁移为文件 URL 后会自动原样返回。
 */
export function safeMediaUrl<T extends string | null | undefined>(
  value: T,
): T extends string ? string | null : T {
  if (!value) return value as any;
  if (isLegacyBase64Image(value)) return null as any;
  return value as any;
}
