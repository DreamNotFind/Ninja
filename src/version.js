// 版本号唯一来源：v主版本.次版本.修订号
// 规则：最大位（主版本）先不动；大更新 +1 中间位并清零最后一位；小更新 / 补丁 +1 最后一位。
// 每次改动版本时同步更新 package.json 的 version、index.html 的静态版本文本、README.md 与 CHANGELOG.md。
export const VERSION = '1.10.0';
export const VERSION_LABEL = `v${VERSION}`;
