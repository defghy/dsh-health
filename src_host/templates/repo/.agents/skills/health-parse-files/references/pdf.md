# PDF 预处理

从健康仓库根目录运行以下命令。将 `<$rawfile>` 替换为 `raw/` 下的文件名，按当前 Shell 的规则安全引用。

```sh
node .agents/skills/health-parse-files/scripts/parse_pdf.mts --raw <$rawfile>
```

将命令输出的 `index.json` 路径作为 `$file`。索引按页排列，`page` 从 1 开始。

## 按图文顺序读取

**按 `blocks` 的原顺序交替读取文字和图片，保留它们在页面上的相邻关系。** 脚本根据页面坐标从上到下、同行从左到右排序，并合并连续文字。

例如，原页从上到下依次是「报告 A 标题 → A 的配图 → 报告 B 标题 → B 的配图」，对应的单页数据如下。

```json
{
  "page": 1,
  "blocks": [
    { "type": "text", "content": "检查报告 A" },
    { "type": "image", "path": "1-2.png" },
    { "type": "text", "content": "检查报告 B" },
    { "type": "image", "path": "1-1.png" }
  ]
}
```

本例中，`1-2.png` 对应报告 A，`1-1.png` 对应报告 B。不要按文件名重新排序，也不要把所有图片移到文字末尾。图片路径相对于索引目录，同一图片可能在多个位置出现。

结合图片前后的标题、图注和正文判断归属。若正文缺失、仅有页眉页脚或图片可能包含独立报告，打开对应图片核对。多栏排版、表格错位或矢量图缺失时，复核原 PDF。