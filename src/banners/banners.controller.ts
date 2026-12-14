import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import { memoryStorage } from "multer";
import { AdminGuard } from "../auth/guards/admin.guard";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { UploadsService } from "../uploads/uploads.service";
import { BannersService } from "./banners.service";
import {
  AdminBannerQueryDto,
  CreateBannerDto,
  GetAppBannersQueryDto,
  ToggleBannerStatusDto,
  UpdateBannerDto,
} from "./dto/banner.dto";

@ApiTags("Banners")
@Controller("banners")
export class BannersController {
  constructor(
    private readonly bannersService: BannersService,
    private readonly uploadsService: UploadsService,
  ) {}

  // ─── Public / App Banner Display & Tracking ───────────────────────────────

  @Get()
  @ApiOperation({
    summary: "Get active ad banners to display in the app",
    description:
      "Returns active, currently scheduled banners filtered by placement (e.g. HOME, ECOM, MARKETPLACE, POPUP) and optional userType, sorted by sortOrder.",
  })
  getActiveBanners(@Query() query: GetAppBannersQueryDto) {
    return this.bannersService.getActiveBanners(query);
  }

  @Post(":id/impression")
  @ApiOperation({ summary: "Track a banner impression (viewport view)" })
  @ApiParam({ name: "id", type: Number })
  trackImpression(@Param("id", ParseIntPipe) id: number) {
    return this.bannersService.trackImpression(id);
  }

  @Post(":id/click")
  @ApiOperation({
    summary: "Track a banner click and return target action metadata",
  })
  @ApiParam({ name: "id", type: Number })
  trackClick(@Param("id", ParseIntPipe) id: number) {
    return this.bannersService.trackClick(id);
  }

  // ─── Admin Management (must precede ":id" route) ──────────────────────────

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Get("admin")
  @ApiOperation({ summary: "[Admin] List all banners with CTR stats" })
  adminFindAll(@Query() query: AdminBannerQueryDto) {
    return this.bannersService.adminFindAll(query);
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Post("admin/upload-image")
  @ApiOperation({ summary: "[Admin] Upload a banner image to object storage" })
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      properties: {
        file: { type: "string", format: "binary" },
      },
      required: ["file"],
    },
  })
  @UseInterceptors(
    FileInterceptor("file", {
      storage: memoryStorage(),
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  async uploadBannerImage(@UploadedFile() file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException("No file uploaded");
    }
    if (!file.mimetype?.startsWith("image/")) {
      throw new BadRequestException("Only image/* files are allowed");
    }
    const results = await this.uploadsService.uploadImages([file]);
    return results[0];
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Post("admin")
  @ApiOperation({ summary: "[Admin] Create a new app banner" })
  create(@Body() dto: CreateBannerDto) {
    return this.bannersService.create(dto);
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Get("admin/:id")
  @ApiOperation({ summary: "[Admin] Get banner detail and CTR stats" })
  @ApiParam({ name: "id", type: Number })
  adminFindOne(@Param("id", ParseIntPipe) id: number) {
    return this.bannersService.adminFindOne(id);
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Patch("admin/:id")
  @ApiOperation({ summary: "[Admin] Update an app banner" })
  @ApiParam({ name: "id", type: Number })
  update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateBannerDto,
  ) {
    return this.bannersService.update(id, dto);
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Patch("admin/:id/status")
  @ApiOperation({ summary: "[Admin] Activate or deactivate a banner" })
  @ApiParam({ name: "id", type: Number })
  toggleStatus(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: ToggleBannerStatusDto,
  ) {
    return this.bannersService.toggleStatus(id, dto.isActive);
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @ApiBearerAuth()
  @Delete("admin/:id")
  @ApiOperation({ summary: "[Admin] Delete a banner" })
  @ApiParam({ name: "id", type: Number })
  remove(@Param("id", ParseIntPipe) id: number) {
    return this.bannersService.remove(id);
  }

  // ─── Public Banner Detail ─────────────────────────────────────────────────

  @Get(":id")
  @ApiOperation({ summary: "Get a single active app banner by ID" })
  @ApiParam({ name: "id", type: Number })
  getActiveBannerById(@Param("id", ParseIntPipe) id: number) {
    return this.bannersService.getActiveBannerById(id);
  }
}
