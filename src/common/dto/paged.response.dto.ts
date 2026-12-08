export class PagedResponseDto<T> {
  data: T[];
  total: number;
  page: number;
  last_page: number;

  static of<T>(
    data: T[],
    total: number,
    page: number,
    limit: number,
  ): PagedResponseDto<T> {
    const response = new PagedResponseDto<T>();
    response.data = data;
    response.total = total;
    response.page = page;
    response.last_page = Math.ceil(total / limit);
    return response;
  }
}

export class ApiResponseDto<T> {
  success: boolean;
  message: string;
  data?: T;
  errors?: string[];
  timestamp: Date;
}

export class ErrorResponseDto {
  success: false;
  message: string;
  errors: string[];
  statusCode: number;
  timestamp: Date;
  path: string;
}