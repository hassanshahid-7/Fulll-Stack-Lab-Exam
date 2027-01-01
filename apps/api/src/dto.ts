import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
const NAME = /^[a-z0-9_-]{1,40}$/;
export class LoginDto {
  @IsString() @Length(1, 40) username!: string;
  @IsString() @Length(1, 100) password!: string;
}
export class CommandDto {
  @Matches(/^[\w.:-]{1,80}$/) key!: string;
  @IsInt() @Min(0) version!: number;
  @IsIn(['open', 'queue', 'record', 'submit', 'publish']) action!: 'open' | 'queue' | 'record' | 'submit' | 'publish';
  @IsOptional() @Matches(NAME) score?: string;
  @IsOptional() @IsArray() @ArrayMinSize(2) @ArrayMaxSize(4) @IsInt({ each: true }) @Min(0, { each: true }) @Max(17, { each: true }) target?: number[];
  @IsOptional() @IsInt() @Min(-1) @Max(3) stall?: number;
}
export class ScoreDto {
  @Matches(NAME) name!: string;
  @IsObject() score!: object;
}
export class AnalysisDto {
  @IsOptional() @Matches(NAME) score?: string;
  @IsOptional() @IsObject() draft?: object;
}
export class ScoreRefDto {
  @Matches(NAME) score!: string;
}
export class AcceptDto {
  @Matches(NAME) score!: string;
  @Matches(NAME) name!: string;
  @IsOptional() @Matches(NAME) parentShow?: string;
}
export class NodeDto {
  @Matches(NAME) score!: string;
  @IsInt() @Min(0) @Max(8) beat!: number;
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(4) @IsInt({ each: true }) @Min(0, { each: true }) @Max(17, { each: true }) pose!: number[];
  @IsBoolean() used!: boolean;
}
export class CheckDto extends NodeDto {
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(4) @IsInt({ each: true }) @Min(0, { each: true }) @Max(17, { each: true }) target!: number[];
  @IsInt() @Min(-1) @Max(3) stall!: number;
  @IsOptional() @IsArray() @IsInt({ each: true }) @Min(0, { each: true }) @Max(17, { each: true }) previous?: number[];
}
export class PredictDto {
  @IsInt() @Min(0) @Max(80) contrast!: number;
  @IsInt() @Min(0) @Max(100) focus!: number;
  @IsInt() @Min(0) @Max(25) haze!: number;
}
