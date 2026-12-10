希望实现一个功能：TabUploadMed

$health：github的repo路径

用户选择本地目录的一个图片，或者pdf，或者其他文档。会拷贝文件到目录，并发起一次agent对话`$upload_parse_chat`，具体步骤
- 选中的文件拷贝一份到$health/raw
    - 文件重命名为：`$文件原名_$文件md5.$文件扩展名`。文件md5为从文件内容计算出的md5值
- 判断是否存在执行中的`$upload_parse_chat`，
    - 存在时：
        - 文件加入待处理队列 $unhandleFiles
    - 不存在时：
        a. 以$health为工作目录，发起一次agent对话`$upload_parse_chat`，主要动作：
            - 提取本次需要处理的文件列表：$files
                - 从 $unhandleFiles 中提取50个文件
            - 触发一个skill，地址：`dsh-health/src_host/templates/skills/health-parse-files/SKILL.md`
                - 提示词：`/health-parse-files 处理以下资料：$files, $当前患者中文 $当前患者英文...`
                - skill就在`$health/.agents/skills/`下
            - 能够追踪`$upload_parse_chat`进度，知道是否完成，并把状态显示在界面上
            - 完成后判断 $unhandleFiles 是否为空
                - 为空：结束
                - 不为空：重复步骤`a`
