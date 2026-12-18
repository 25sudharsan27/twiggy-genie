import { Controller, Get, Headers } from '@nestjs/common';
import { userFromAuth } from '../auth/auth.service';
import { viewCart } from './cart.service';

@Controller('api/cart')
export class CartController {
  @Get()
  async cart(@Headers('authorization') authorization: string) {
    return viewCart(await userFromAuth(authorization));
  }
}
