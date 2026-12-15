import rawBenchmarksTop10 from "@data/benchmarks_top10.json";
import rawHardwareRegistry from "@data/hardware_registry.json";
import rawModelsRegistry from "@data/models_registry.json";
import rawScenariosPresets from "@data/scenarios_presets.json";
import {
  BenchmarksTop10RegistrySchema,
  type BenchmarksTop10Registry,
} from "./benchmarks";
import { HardwareRegistrySchema, type HardwareRegistry } from "./hardware";
import { ModelsRegistrySchema, type ModelsRegistry } from "./models";
import { ScenariosPresetsSchema, type ScenariosPresets } from "./scenarios";

export * from "./benchmarks";
export * from "./common";
export * from "./hardware";
export * from "./models";
export * from "./scenarios";

export function validateModelsRegistry(input: unknown): ModelsRegistry {
  return ModelsRegistrySchema.parse(input);
}

export function validateHardwareRegistry(input: unknown): HardwareRegistry {
  return HardwareRegistrySchema.parse(input);
}

export function validateScenariosPresets(input: unknown): ScenariosPresets {
  return ScenariosPresetsSchema.parse(input);
}

export function validateBenchmarksTop10(
  input: unknown,
): BenchmarksTop10Registry {
  return BenchmarksTop10RegistrySchema.parse(input);
}

export function loadModelsRegistry(): ModelsRegistry {
  return validateModelsRegistry(rawModelsRegistry);
}

export function loadHardwareRegistry(): HardwareRegistry {
  return validateHardwareRegistry(rawHardwareRegistry);
}

export function loadScenariosPresets(): ScenariosPresets {
  return validateScenariosPresets(rawScenariosPresets);
}

export function loadBenchmarksTop10(): BenchmarksTop10Registry {
  return validateBenchmarksTop10(rawBenchmarksTop10);
}

export interface ValidatedRegistries {
  modelsRegistry: ModelsRegistry;
  hardwareRegistry: HardwareRegistry;
  scenariosPresets: ScenariosPresets;
  benchmarksTop10: BenchmarksTop10Registry;
}

export function loadAllRegistries(): ValidatedRegistries {
  return {
    modelsRegistry: loadModelsRegistry(),
    hardwareRegistry: loadHardwareRegistry(),
    scenariosPresets: loadScenariosPresets(),
    benchmarksTop10: loadBenchmarksTop10(),
  };
}
