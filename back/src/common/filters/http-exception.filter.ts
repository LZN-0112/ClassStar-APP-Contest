import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = '服务器内部错误';
    let code = 5000;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse() as any;
      message = typeof res === 'string' ? res : res.message || message;
      code = res.code || this.mapHttpStatusToCode(status);
    } else if (exception instanceof Error) {
      // body-parser / http-errors（如 PayloadTooLargeError、entity.parse.failed）自带 4xx 语义，
      // 不能落入 500 兜底，按其状态码映射并统一中文文案
      const err = exception as any;
      const errStatus = Number(err.statusCode || err.status);
      if (Number.isInteger(errStatus) && errStatus >= 400 && errStatus < 500) {
        status = errStatus;
        code = this.mapHttpStatusToCode(status);
        if (err.type === 'entity.too.large' || status === HttpStatus.PAYLOAD_TOO_LARGE) {
          message = '请求体过大，最大支持 10MB';
        } else if (err.type === 'entity.parse.failed' || exception instanceof SyntaxError) {
          message = '请求体格式错误，请检查 JSON 格式';
        } else {
          message = err.expose && typeof err.message === 'string' ? err.message : '请求参数错误';
        }
      } else {
        message = exception.message;
      }
    }

    // 兜底统一 body-parser 英文异常文案（部分链路会先包装为 BadRequestException，在此统一收口）
    if (status === HttpStatus.PAYLOAD_TOO_LARGE) {
      message = '请求体过大，最大支持 10MB';
      code = 4130;
    } else if (
      status === HttpStatus.BAD_REQUEST &&
      typeof message === 'string' &&
      /json|unexpected|expected/i.test(message) &&
      !/[\u4e00-\u9fa5]/.test(message)
    ) {
      message = '请求体格式错误，请检查 JSON 格式';
    }

    response.status(status).json({
      code,
      message: Array.isArray(message) ? message[0] : message,
      data: null,
      timestamp: new Date().toISOString(),
    });
  }

  private mapHttpStatusToCode(status: number): number {
    const codeMap: Record<number, number> = {
      [HttpStatus.BAD_REQUEST]: 4000,
      [HttpStatus.UNAUTHORIZED]: 4010,
      [HttpStatus.FORBIDDEN]: 4030,
      [HttpStatus.NOT_FOUND]: 4040,
      [HttpStatus.CONFLICT]: 4090,
      [HttpStatus.PAYLOAD_TOO_LARGE]: 4130,
      [HttpStatus.UNPROCESSABLE_ENTITY]: 4220,
      [HttpStatus.TOO_MANY_REQUESTS]: 4290,
      [HttpStatus.INTERNAL_SERVER_ERROR]: 5000,
    };
    return codeMap[status] || 5000;
  }
}
