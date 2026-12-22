import React, { useId } from 'react'
import { useApp } from '@client/global'

export function GithubAuth({ busy, onAuthorize }: { busy: boolean; onAuthorize: (pat: string) => void }) {
  const { t } = useApp()
  const formName = useId()
  const [form] = AntForm.useForm()

  function submit({ pat }: { pat: string }) {
    onAuthorize(pat)
    form.resetFields()
  }

  return (
    <AntForm
      className="health-form"
      name={formName}
      form={form}
      onFinish={submit}
      footer={(
        <div className="health-actions">
          <AntButton type="submit" color="primary" disabled={busy}>{t(`绑定`)}</AntButton>
          <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">{t(`没有PAT？去 Github 创建`)}</a>
        </div>
      )}
    >
      <AntForm.Item
        name="pat"
        label={t(`GitHub 个人访问令牌（PAT）`)}
        rules={[{ required: true, whitespace: true, message: t(`请输入个人访问令牌。`) }]}
        description={<p className="health-muted">{t(`医疗资料保存在你自己私有 Github 项目。PAT 保存在本机。`)}</p>}
      >
        <AntInput className="health-input" name="pat" type="password" autoComplete="off" disabled={busy} />
      </AntForm.Item>
    </AntForm>
  )
}
