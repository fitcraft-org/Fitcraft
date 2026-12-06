import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res } from '@nestjs/common';
import {
  addMembersSchema,
  conversationPatchSchema,
  createConversationSchema,
  editMessageSchema,
  inboxQuerySchema,
  memberRoleSchema,
  messagesQuerySchema,
  reactionSchema,
  readMarkSchema,
  reportMessageSchema,
  sendMessageSchema,
  type ConversationPatch,
  type CreateConversationInput,
  type InboxQuery,
  type MessagesQuery,
  type ReportMessageInput,
  type SendMessageInput,
} from '@fitcraft/shared';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { ConversationsService } from './conversations.service';
import { MessagesService } from './messages.service';

/** `me` (leave) or a member's id. */
const memberParam = z.union([z.literal('me'), z.string().uuid()]);

/** The Share tab: chats and their messages. Everything here needs a signed-in member. */
@Controller('conversations')
export class ConversationsController {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly messages: MessagesService,
  ) {}

  @Get()
  inbox(@CurrentUser() user: AuthUser, @Query(zod(inboxQuerySchema)) q: InboxQuery) {
    return this.conversations.inbox(user.id, q);
  }

  @Get('unread')
  unread(@CurrentUser() user: AuthUser) {
    return this.conversations.unread(user.id);
  }

  @Get('moving')
  moving(@CurrentUser() user: AuthUser) {
    return this.conversations.moving(user.id);
  }

  /** 201 for a new chat; 200 with the existing direct chat. */
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body(zod(createConversationSchema)) body: CreateConversationInput,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { detail, created } = await this.conversations.create(user.id, body);
    reply.status(created ? 201 : 200);
    return detail;
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.conversations.detail(user.id, id);
  }

  @Patch(':id')
  patch(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(conversationPatchSchema)) body: ConversationPatch) {
    return this.conversations.patch(user.id, id, body);
  }

  /** Decline a request. */
  @Delete(':id')
  @HttpCode(204)
  async decline(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.conversations.decline(user.id, id);
  }

  @Post(':id/accept')
  @HttpCode(200)
  accept(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.conversations.accept(user.id, id);
  }

  @Post(':id/members')
  @HttpCode(200)
  addMembers(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(addMembersSchema)) body: z.infer<typeof addMembersSchema>) {
    return this.conversations.addMembers(user.id, id, body.userIds);
  }

  @Patch(':id/members/:userId')
  setRole(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(zod(memberRoleSchema)) body: z.infer<typeof memberRoleSchema>,
  ) {
    return this.conversations.setRole(user.id, id, userId, body.role);
  }

  @Delete(':id/members/:userId')
  @HttpCode(204)
  async removeMember(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('userId', zod(memberParam)) userId: string) {
    await this.conversations.removeMember(user.id, id, userId);
  }

  // ---------------------------------------------------------------- messages

  @Get(':id/messages')
  messagesList(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query(zod(messagesQuerySchema)) q: MessagesQuery) {
    return this.messages.list(user.id, id, q);
  }

  /** 201 for a new message; 200 with the saved one when the same `clientId` is sent again. */
  @Post(':id/messages')
  async send(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(sendMessageSchema)) body: SendMessageInput,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { message, created } = await this.messages.send(user.id, id, body);
    reply.status(created ? 201 : 200);
    return message;
  }

  @Patch(':id/messages/:mid')
  edit(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('mid', ParseUUIDPipe) mid: string,
    @Body(zod(editMessageSchema)) body: z.infer<typeof editMessageSchema>,
  ) {
    return this.messages.edit(user.id, id, mid, body.body);
  }

  @Delete(':id/messages/:mid')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('mid', ParseUUIDPipe) mid: string) {
    await this.messages.remove(user.id, id, mid);
  }

  @Put(':id/messages/:mid/reaction')
  react(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('mid', ParseUUIDPipe) mid: string,
    @Body(zod(reactionSchema)) body: z.infer<typeof reactionSchema>,
  ) {
    return this.messages.react(user.id, id, mid, body.reaction);
  }

  @Delete(':id/messages/:mid/reaction')
  unreact(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('mid', ParseUUIDPipe) mid: string) {
    return this.messages.react(user.id, id, mid, null);
  }

  @Post(':id/messages/:mid/report')
  @HttpCode(201)
  async report(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('mid', ParseUUIDPipe) mid: string,
    @Body(zod(reportMessageSchema)) body: ReportMessageInput,
  ) {
    await this.messages.report(user.id, id, mid, body);
  }

  @Post(':id/read')
  @HttpCode(204)
  async read(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(readMarkSchema)) body: z.infer<typeof readMarkSchema>) {
    await this.messages.markRead(user.id, id, body.messageId);
  }

  @Post(':id/typing')
  @HttpCode(204)
  async typing(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.messages.typing(user.id, id);
  }
}
