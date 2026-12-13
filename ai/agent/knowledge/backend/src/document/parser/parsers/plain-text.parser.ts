// 本地纯文本解析器 （md, txt）
export function parsePlainText(buffer: Buffer): string {
  return buffer.toString('utf-8');
}
