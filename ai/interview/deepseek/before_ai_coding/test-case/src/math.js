function add(a, b) {
  // 验证参数是否为数字
  if (typeof a !== 'number' || typeof b !== 'number') {
    throw new TypeError('add 只能处理数字参数');
  }
  return a + b;
}
// commonjs 导出模块
module.exports = {
  add,
}
