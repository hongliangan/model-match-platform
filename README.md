# 企业级混合大模型与算力按需匹配决策平台

面向企业 AI 选型与架构规划的在线白盒决策工作台（纯前端无状态引擎，支持公网演示及政企客户内网 Nginx 纯静态离线部署）。

## 核心特性

- **7 套行业场景蓝图 + 业务语言翻译器**：合同与标书深审、高并发智能客服、企业知识库 RAG、研发代码助手、批量文档/票据离线加工、复杂 Agent 与战略分析、高频 AI Coding（Agentic 研发）；支持"暂不清楚"保守中位值兜底与并发/TTFT/TPOT/TTOT 专家参数精调。
- **26 款 2026-12 最新标杆与小体量经济模型 + 10 大权威 Benchmark Top 10 独立页**：覆盖从 4B/8B/14B 轻量端侧与单卡开源模型、极低价 Flash/Nano/Lite API 到顶级旗舰的完整梯队，内建独立「模型库与 Benchmark 榜单」视图，完整展示 BenchLM Coding / Reasoning / Agentic / Multimodal / Open-Source / Small Models / Chinese、Epoch AI SWE-bench Verified、Berkeley BFCL v4、Vectara HHEM-2.3 等 10 大权威榜单 Top 10、原始分、0–100 标准分及官方直链。
- **第一道闸门（6 项硬约束剪枝）**：涉密数据严格不出域 100% 一票否决闭源模型并记录结构化淘汰原因。
- **第二道闸门（双轴量化寻优）**：Benchmark 空值按比例重分配权重（零 NaN）、对数成本归一化、五维偏好滑块与帕累托备选对比（高配前沿 / 低成本平替）。
- **国产化昇腾算力匹配与推理加速引擎**：严格锁定 5 个商用 SKU（`910b_32g`、`910b_64g`、`910c_64g`、`950pr_84g_ddr5`、`950dt_96g_hbm`），支持普通 8 卡 / 风冷超节点（Atlas 850E）/ 液冷超节点（Atlas 900 A3 / 950 SuperPoD）、固定 1:1 PD 分离（含 950PR+950DT 异构黄金配比及小流量主动提示）与分布式 KV Cache。
- **多子环节组合与一键交付**：支持多子负载架构汇总、一键导出 Markdown / 打印级 PDF 建议书及 AI 网关路由策略 JSON。

## 本地开发与校验

```bash
npm install
npm run dev          # 启动本地开发工作台
npm test             # 运行 Zod 契约、决策引擎与导出全量单测
npm run typecheck    # TypeScript 严格类型检查
npm run build        # 编译纯静态产物至 dist/（可直接部署内网 Nginx）
npm run sync:prices  # 同步公开 MaaS 价格（内置 Zod 校验闸门）
```
