package io.donghof.ws;

/**
 * 서버 → 클라이언트 단일 이벤트 봉투. 클라이언트는 type 으로 분기한다.
 *
 * <pre>
 * snapshot      공간 진입 직후 전체 상태 {self, space, players, counter}
 * player.join   PlayerView
 * player.leave  {id}
 * player.move   {id, fromX, fromY, x, y}
 * chat          {id, nickname, text}
 * cheers        {id, nickname}
 * npc.say       {name, text}                 카운터(서아/마스터) 말풍선
 * counter       {mode, name}                 MASTER ↔ ALBA 전환
 * order.ack     {orderId, dish}              주문자에게
 * order.new     {orderId, dish, nickname, spaceName}   마스터에게
 * order.done    {orderId}                    마스터에게
 * dish.served   {forId, nickname, dish{name,imageUrl,description}, by, comment}
 * room.created  {roomId, inviteCode}
 * error         {code, message}
 * </pre>
 */
public record ServerEvent(String type, Object data, long ts) {
    public static ServerEvent of(String type, Object data) {
        return new ServerEvent(type, data, System.currentTimeMillis());
    }
}
