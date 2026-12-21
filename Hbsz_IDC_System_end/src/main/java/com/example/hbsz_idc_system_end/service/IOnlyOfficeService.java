package com.example.hbsz_idc_system_end.service;

import jakarta.servlet.http.HttpServletResponse;

import java.util.Map;

/**
 * OnlyOffice 在线编辑服务。
 * <p>
 * 提供编辑配置生成、保存回调处理、文档原文件下载（供 OnlyOffice DS 拉取）能力。
 *
 * @author hbsz
 */
public interface IOnlyOfficeService {

    /**
     * 生成编辑器初始化配置（含 JWT 签名）。
     *
     * @param docId 文档ID
     * @param mode  edit 或 view
     * @return 配置 Map（前端传给 DocsAPI.DocEditor）
     */
    Map<String, Object> buildEditConfig(Long docId, String mode);

    /**
     * 处理 OnlyOffice DS 的保存回调，下载新版本文件并落盘。
     *
     * @param body 回调请求体
     * @return { error: 0 } 表示成功
     */
    Map<String, Object> handleCallback(Map<String, Object> body);

    /**
     * 供 OnlyOffice DS 拉取文档原文件（免用户认证）。
     *
     * @param docId   文档ID
     * @param response HTTP 响应
     */
    void downloadFile(Long docId, HttpServletResponse response);

    /**
     * 校验 OnlyOffice DS 回调请求携带的 JWT。
     * <p>
     * DS 启用 JWT 后，回调与拉取文件请求均会在 Authorization 头携带用同一
     * JWT_SECRET 签名的 Bearer token。后端校验通过才可信任请求来源，
     * 防止外部伪造回调触发 SSRF 或文档篡改。
     *
     * @param authHeader Authorization 头值（形如 "Bearer xxx"），可为 null
     * @return true 校验通过；false 校验失败、token 缺失或未配置 JWT 密钥
     */
    boolean validateCallbackToken(String authHeader);
}
