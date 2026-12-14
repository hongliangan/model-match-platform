import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { loadAllRegistries } from "@/schemas";

const { modelsRegistry, hardwareRegistry, scenariosPresets } =
  loadAllRegistries();

export default function App() {
  const openCount = modelsRegistry.models.filter((m) => m.is_open_weight).length;
  const maasCount = modelsRegistry.models.length - openCount;

  return (
    <main className="min-h-screen bg-background px-6 py-10">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge>M1 数据契约与底座就绪</Badge>
            <Badge variant="secondary">纯前端无状态架构</Badge>
            <Badge variant="outline">
              数据快照 {modelsRegistry.updated_at}
            </Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
            企业级混合大模型与算力按需匹配决策平台
          </h1>
          <p className="text-sm text-muted-foreground">
            Zod 强类型校验已全部通过，等待确认后进入 M2 核心决策引擎开发。
          </p>
        </header>

        <section className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>模型注册表</CardTitle>
              <CardDescription>data/models_registry.json</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="text-2xl font-bold">
                {modelsRegistry.models.length} 个标杆模型
              </p>
              <p className="text-muted-foreground">
                开源私有化 {openCount} 个 · 外部 MaaS API {maasCount} 个
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>昇腾算力 SKU</CardTitle>
              <CardDescription>data/hardware_registry.json</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="text-2xl font-bold">
                {hardwareRegistry.skus.length} 个商用 SKU
              </p>
              <p className="text-muted-foreground">
                PD 分离锁定 {hardwareRegistry.pd_disaggregation_ratio} 配比
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>行业蓝图模板</CardTitle>
              <CardDescription>data/scenarios_presets.json</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="text-2xl font-bold">
                {scenariosPresets.scenarios.length} 套行业场景
              </p>
              <p className="text-muted-foreground">
                内置 {scenariosPresets.business_converters.length} 项业务量换算器
              </p>
            </CardContent>
          </Card>
        </section>
      </div>
    </main>
  );
}
