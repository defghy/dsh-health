# 医疗报告（DSH Health 插件）

收集医疗报告(图片，pdf)，借助AI解析为结构化json，辅助AI诊断。数据存储到个人 GitHub 私有仓库。

## 使用

1. dsh安装插件: `dsh-health`
2. 按照指引将本人github权限(pat)授权给`dsh-health`，创建私人项目
3. 新建患者
4. 选择要上传的医疗报告（多文件，文件夹）
5. 在agent工作区中提问，比如：明天去看心内科，给我总结一份AAA的相关病史pdf

## 安装

```
dsh plugin --profile web add -w @yuhufe/dsh-health
```

## 开发

`npm run dev`

### web启动dsh

这种方式便于`win + wsl`开发，刷新页面就能得到新的效果。app方式对wsl支持的不好

```sh
 npx dsh plugin --profile web add -w link:/home/hy911/project/defghy/dsh-health
 npx dsh web
```
