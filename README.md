# 医疗报告（DSH Health 插件）

收集医疗报告（图片、PDF、XLSX电子表格），借助AI解析为结构化json，辅助AI诊断。数据存储到个人 GitHub 私有仓库。

## 功能

![上传报告 → AI 解析为 JSON → 提交到 GitHub 私有仓库 → 使用健康管理工作区](https://raw.githubusercontent.com/defghy/dsh-health/main/docs/core-flow.svg)

## 使用

![PC 使用教程](https://raw.githubusercontent.com/defghy/dsh-health/main/docs/pc-demo.gif)

1. dsh安装插件: `@yuhufe/dsh-health`
2. 按照指引将本人github权限(pat)写入本地，创建私人项目
3. 新建患者
4. 上传医疗报告（多文件，文件夹），需要agent解析
5. 在agent工作区中提问，比如：
    - 整理过去三年的体检报告，分析血糖变化趋势
    - 明天要去看心内科，帮我生成一份相关病史摘要pdf给医生
    - 北京医生曾经开过的胃药，我附近社康有没有，没有的话查查有没有平替药

## 安装

```
dsh plugin --profile web add -w @yuhufe/dsh-health
```

## Why
<details>
<summary>项目背景</summary>

现代医院基本都有小程序或者app，提供就医过程中报告的查询，但是 2026-12 为止依然存在以下缺陷：

- 数据隔离：A医院医生看不到B医院检查结果
- 有效期：仅能看到半年到1年内的报告
- 纸质报告：不是所有报告都入网，有时仅提供纸质报告

### 演进

#### AI时代前

我一直有收集医疗报告的习惯，因为每次就医医生会询问病史以及当时的检查结果。
报告一般是 下载/截图/拍照，然后按照日期和科室分文件夹进行存放

#### AI-2026

AI时代我之前存的报告有了更多的用户，用agent：问答诊断建议，生成简要病史给医生，询问药物用法用量，对医生治疗方案进行解释。收集报告工作流如下：

- a. 去医院就医
- b. 下载/截图/拍照 本次的医疗报告
- c. 文件拷贝到对应github目录
- d. 使用agent将新的报告内容转化为json
- e. 医疗报告，json数据 提交到github

其中c，d，e步是回家后在pc完成的

#### dsh-go

`dsh`开放了agent相关功能api给插件，`dsh-go`可以在手机上实现nodejs环境。于是开发了`health`插件，简化c,d,e步骤，可以直接手机上操作

### 为什么是github

为了实现数据同步，需要一个云存储空间而且是免费的，有足够多的api。正常人一生的检查报告，大概1-2个GB就够了，实际大概率小于这个数。我第一个想到的就是github，足够多的生态，缺点是国内连接不稳定。

另外数据隐私上，项目虽然是私有的，github理论上是可以看到的

### 缺陷&未来

当前的使用，还是有一些繁琐不方便的地方

- 医疗数据收集数据繁琐：每次看完医生需要将相关检查一一收集整理，并上传。
    - 未来：如果全国医院数据可以打通并对外授权，对于医生和患者都能方便不少
- 饮食数据收集困难：药食不分家，食物也是医疗的重要环节之一。
    - 外卖：平台提供下载，但是数据会有混淆。
        - 可能是买给其他人的。
        - 数据不显示食物，而是商家的产品名比如：商务套餐。无法使用
    - 线下：这种要么口述，要么拍照
        - 使用困难，每顿饭都做一次负担太重
        - agent识别速度慢（几分钟）

</details>

## health - 医疗报告项目

医疗报告以及JSONL数据存放在用户私人github项目中

- 项目地址：`https://github.com/${user}/health`
- 目录结构：[health_repo_catalog.md](https://github.com/defghy/dsh-health/blob/main/src_host/templates/repo/docs/health_repo_catalog.md)

## 开发

`npm run dev`

### web启动dsh

这种方式便于`win + wsl`开发，刷新页面就能得到新的效果。app方式对wsl支持的不好

```sh
 npx dsh plugin --profile web add -w link:/home/hy911/project/defghy/dsh-health
 npx dsh web
```
