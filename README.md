# 医疗报告（DSH Health 插件）

收集医疗报告(图片，pdf)，借助AI解析为结构化json，辅助AI诊断。数据存储到个人 GitHub 私有仓库。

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

## git项目 - health

医疗报告以及结构化数据存放在用户私人github项目中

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
