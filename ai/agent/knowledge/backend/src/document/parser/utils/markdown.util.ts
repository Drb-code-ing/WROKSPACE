/**
 * •浏览器上传文件时，文件名容易被按 latin1 编码乱码，这个函数尝试把它转成 utf8。
 * •果转出来有乱码符号（�）或者转换报错，就直接用原来的文件名，不强行改。
 */
export function decodeUploadFilename(filename?: string | null): string {
  if (!filename) return '';

  try {
    // latin1（ISO-8859-1）单字节编码，覆盖英文字符，不支持中文，常造成中文乱码。
    // 把用 latin1 编码读出来的文件名字节，重新转成 utf8 字符串，用来解决上传文件名中文乱码。
    const decoded = Buffer.from(filename, 'latin1').toString('utf8');

    // 解码失败会出现替换字符，此时保留原值 \uFFFD 就是 �
    if (decoded.includes('\uFFFD')) return filename;

    return decoded;
  } catch {
    return filename;
  }
}

// 获取文件扩展名 如 abd.md -> md
export function getExtension(filename?: string | null): string {
  if (!filename || !filename.includes('.')) return '';

  return filename?.slice(filename.lastIndexOf('.') + 1).toLocaleLowerCase();
}

/** 去掉扩展名作为文档标题；空文件名时返回「未命名文档」 */
export function titleFromFilename(filename?: string | null): string {
  if (!filename) return '未命名文档';
  const idx = filename.lastIndexOf('.');
  return idx > 0 ? filename.slice(0, idx) : filename;
}
