import { command, query } from '$app/server';
import { archiveProductDto, createProductDto, setPriceDto } from '$lib/remotes/dtos/print-farm.dto';
import { staffOnly, verifyAuth } from '$lib/server/remote-utils';
import { printProductService } from '$lib/server/services/print-product.service';

export const getFilamentProducts = query(staffOnly(() => printProductService.getProducts()));

export const createFilamentProduct = command(
  createProductDto,
  staffOnly(async (dto) => {
    await printProductService.createProduct(dto, verifyAuth().email);
    await getFilamentProducts().refresh();
  }),
);

export const archiveFilamentProduct = command(
  archiveProductDto,
  staffOnly(async (dto) => {
    await printProductService.setArchived(dto);
    await getFilamentProducts().refresh();
  }),
);

export const setFilamentPrice = command(
  setPriceDto,
  staffOnly(async (dto) => {
    await printProductService.setPrice(dto, verifyAuth().email);
    await getFilamentProducts().refresh();
  }),
);
