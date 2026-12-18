import { Controller, Get, Headers, Param, Query } from '@nestjs/common';
import { userFromAuth } from '../auth/auth.service';
import { runTool } from '../tools/tool-registry';
import { listCities } from './catalog.service';

@Controller('api')
export class CatalogController {
  @Get('cities')
  cities() {
    return listCities();
  }

  @Get('restaurants')
  async search(@Headers('authorization') authorization: string, @Query() qs: any) {
    const args = { ...qs, open_now: qs.open_now === 'true', ...(qs.max_price ? { max_price: Number(qs.max_price) } : {}), ...(qs.limit ? { limit: Number(qs.limit) } : {}) };
    return runTool('search_restaurants', await userFromAuth(authorization), args);
  }

  @Get('restaurants/:id/menu')
  async menu(@Headers('authorization') authorization: string, @Param('id') id: string) {
    return runTool('get_menu', await userFromAuth(authorization), { restaurant_id: id });
  }
}
