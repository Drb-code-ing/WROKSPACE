// TDD 测试驱动开发
// 编写测试用例
// chai 是一个测试框架，用于编写测试用例
// 验证功能代码是否符合预期结果
const { expect } = require('chai');
const { add } = require('../src/math');

describe('Math add 测试函数', () => {
  // 测试用例
  it('应该正确返回两个正数相加的结果', () => {
    expect(add(2, 3)).to.equal(5);
  })
  it('应该正确处理负数相加', () => {
    expect(add(-2, -3)).to.equal(-5);
  })
  it('应该正确与0相加', () => {
    expect(add(0, 0)).to.equal(0);
  })
  it('当传入undefined 时，应该抛出TypeError', () => {
    expect(() => add(5)).to.throw(TypeError);
  })
  it('当传入对象时，应该抛出TypeError', () => {
    expect(() => add({}, 3)).to.throw(TypeError);
  })
})