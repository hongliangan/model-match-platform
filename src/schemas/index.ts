import rawHardwareRegistry from "@data/hardware_registry.json";
import rawModelsRegistry from "@data/models_registry.json";
import rawScenariosPresets from "@data/scenarios_presets.json";
import { HardwareRegistrySchema, type HardwareRegistry } from "./hardware";
import { ModelsRegistrySchema, type ModelsRegistry } from "./models";
import { ScenariosPresetsSchema, type ScenariosPresets } from "./scenarios";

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

export function loadModelsRegistry(): ModelsRegistry {
  return validateModelsRegistry(rawModelsRegistry);
}

export function loadHardwareRegistry(): HardwareRegistry {
  return validateHardwareRegistry(rawHardwareRegistry);
}

export function loadScenariosPresets(): ScenariosPresets {
  return validateScenariosPresets(rawScenariosPresets);
}

export interface ValidatedRegistries {
  modelsRegistry: ModelsRegistry;
  hardwareRegistry: HardwareRegistry;
  scenariosPresets: ScenariosPresets;
}

export function loadAllRegistries(): ValidatedRegistries {
  return {
    modelsRegistry: loadModelsRegistry(),
    hardwareRegistry: loadHardwareRegistry(),
    scenariosPresets: loadScenariosPresets(),
  };
}
