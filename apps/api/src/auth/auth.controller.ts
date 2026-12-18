import { Body, Controller, Get, Headers, Post, Put } from '@nestjs/common';
import * as auth from './auth.service';

@Controller('api')
export class AuthController {
  /** POST /api/eval/token {diet, allergens, city, budget} -> {token} */
  @Post('eval/token')
  evalToken(@Body() body: any) {
    return auth.createEvalUser(body);
  }

  @Post('auth/signup')
  signup(@Body() body: any) {
    return auth.signup(body);
  }

  @Post('auth/login')
  login(@Body() body: any) {
    return auth.login(body);
  }

  @Get('me')
  me(@Headers('authorization') authorization: string) {
    return auth.userFromAuth(authorization);
  }

  @Put('me')
  async update(@Headers('authorization') authorization: string, @Body() body: any) {
    return auth.updateProfile(await auth.userFromAuth(authorization), body);
  }
}
