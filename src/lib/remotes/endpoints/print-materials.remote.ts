import { command, query } from '$app/server';
import {
  createPrintMaterialDto,
  materialTypeOrderDto,
  updateAMSDto,
  updatePrintMaterialDto,
} from '$lib/remotes/dtos/print-materials.dto';
import { staffOnly, verifyAuth } from '$lib/server/remote-utils';
import { printMaterialsService } from '$lib/server/services/print-materials.service';

export const getPrintMaterials = query(staffOnly(() => printMaterialsService.getMaterials()));

export const createPrintMaterial = command(
  createPrintMaterialDto,
  staffOnly(async (dto) => {
    const material = await printMaterialsService.createMaterial(dto);
    await getPrintMaterials().refresh();

    return material;
  }),
);

export const updatePrintMaterial = command(
  updatePrintMaterialDto,
  staffOnly(async (dto) => {
    const material = await printMaterialsService.updateMaterial(dto);
    await getPrintMaterials().refresh();

    return material;
  }),
);

export const getMaterialTypeOrder = query(
  staffOnly(() => printMaterialsService.getMaterialTypeOrder()),
);

export const setMaterialTypeOrder = command(
  materialTypeOrderDto,
  staffOnly(async (dto) => {
    const order = await printMaterialsService.setMaterialTypeOrder(dto);
    await getMaterialTypeOrder().refresh();

    return order;
  }),
);

export const getFilamentCatalog = query(
  staffOnly(() => printMaterialsService.getFilamentCatalog()),
);

export const updateAMSForPrinter = command(
  updateAMSDto,
  staffOnly(async (dto) => {
    const { printer_id, ...updates } = dto;

    return await printMaterialsService.updateAMS(printer_id, updates, verifyAuth().email);
  }),
);
