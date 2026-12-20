# 배포: CloudFront + EC2 1대

```
브라우저 ──HTTPS/WSS──▶ CloudFront ──HTTP:8080──▶ EC2 (Spring Boot jar, systemd)
                          │  /vendor/*, /assets/*, 요리 이미지: 캐시
                          └  그 외(REST, /ws): 캐시 없음, 헤더 전부 전달
GitHub Actions(main) ──OIDC──▶ S3에 jar 업로드 ──▶ SSM Run Command 로 deploy.sh
```

- 상태가 서버 메모리에 있어서 **인스턴스는 1대**여야 합니다. 배포(재시작) 때 접속자는 끊기고 "다시 입장"을 누르게 됩니다.
- 8080 포트는 CloudFront 프리픽스 리스트에서만 열립니다. SSH 는 열지 않고 SSM Session Manager 로 접속합니다.
- CloudFront↔EC2 구간은 HTTP 입니다(오리진 인증서 없음). 커스텀 도메인을 붙일 때 ALB+ACM 또는 오리진 TLS 로 올리는 걸 권합니다.
- 이 템플릿은 `cfn-lint` 통과만 확인했고 **실제 계정에 올려 본 적은 없습니다.**

## 1. 스택 만들기 (1회)

```bash
REGION=ap-northeast-2
PL=$(aws ec2 describe-managed-prefix-lists --region $REGION \
  --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing \
  --query 'PrefixLists[0].PrefixListId' --output text)

aws cloudformation deploy --region $REGION --stack-name donghof \
  --template-file infra/donghof.yml --capabilities CAPABILITY_IAM \
  --parameter-overrides VpcId=vpc-xxxx SubnetId=subnet-xxxx CloudFrontPrefixListId=$PL
  # 계정에 GitHub OIDC 공급자가 이미 있으면: CreateGitHubOidcProvider=false

aws cloudformation describe-stacks --region $REGION --stack-name donghof --query 'Stacks[0].Outputs'
```

## 2. (선택) 마스터 비밀값

```bash
aws ssm put-parameter --region $REGION --name /donghof/master-secret --type SecureString --value '충분히-긴-비밀값'
```
없으면 마스터 입장이 꺼지고 알바 서아가 상시 근무합니다. 바꾼 뒤에는 재배포(또는 `systemctl restart donghof`)가 필요합니다.

## 3. GitHub 저장소 변수 (Settings → Secrets and variables → Actions → Variables)

| 변수 | 값 (스택 Outputs) |
|---|---|
| `AWS_REGION` | `ap-northeast-2` |
| `AWS_ROLE_ARN` | `AwsRoleArn` |
| `ARTIFACT_BUCKET` | `ArtifactBucketName` |
| `INSTANCE_ID` | `InstanceId` |
| `DEPLOY_DOCUMENT` | `DeployDocumentName` |

변수를 넣은 뒤 Actions 탭에서 `build` 워크플로를 수동 실행하거나 main 에 푸시하면 배포됩니다. 접속 주소는 Outputs 의 `SiteUrl`.

## 알아둘 점
- 인스턴스를 **stop/start** 하면 퍼블릭 DNS 가 바뀌어 CloudFront 오리진이 끊깁니다(재부팅은 괜찮음). 그때는 1번 명령을 다시 실행하세요.
- 삭제: S3 버킷을 비운 뒤 `aws cloudformation delete-stack --stack-name donghof`.
